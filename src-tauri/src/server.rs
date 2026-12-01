//! Local overlay server (127.0.0.1 only).
//!
//!   GET /overlay?token=…   the OBS Browser Source page (transparent)
//!   GET /ws?token=…&role=… WebSocket stream of config + input events
//!   GET /art/<id>/<file>   user artwork
//!   GET /assets/…          the overlay's own JS/CSS bundle
//!
//! Security: bound to loopback only; the WebSocket (the only endpoint that
//! carries input) requires the secret token; Host headers other than
//! localhost/127.0.0.1 are rejected to defeat DNS-rebinding from web pages.

use std::net::SocketAddr;
use std::sync::atomic::Ordering;

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, RawQuery, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::broadcast::error::RecvError;

use crate::state::{valid_id, Shared};

#[derive(Deserialize)]
struct WsQuery {
    token: Option<String>,
    role: Option<String>,
}

pub async fn run(state: Shared) {
    let wanted = state.settings.read().port;
    let mut listener = None;
    for port in wanted..wanted.saturating_add(10) {
        match tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await {
            Ok(l) => {
                listener = Some((l, port));
                break;
            }
            Err(e) => state.diag("warn", format!("Port {port} unavailable: {e}")),
        }
    }
    let Some((listener, port)) = listener else {
        let msg = format!("Could not start the overlay server on ports {wanted}-{}", wanted + 9);
        state.diag("error", &msg);
        *state.server_error.write() = Some(msg);
        return;
    };
    if port != wanted {
        let msg = format!("Port {wanted} was busy, the overlay is using port {port} for this session. Update the OBS URL or change the port in Settings.");
        state.diag("warn", &msg);
        *state.server_error.write() = Some(msg);
    }
    state.port.store(port, Ordering::SeqCst);
    state.diag("info", format!("Overlay server listening on http://127.0.0.1:{port}"));

    let app = Router::new()
        .route("/", get(|| async { Redirect::temporary("/overlay") }))
        .route("/overlay", get(overlay_page))
        .route("/ws", get(ws_handler))
        .route("/art/{id}/{file}", get(art_file))
        .route("/health", get(|| async { "ok" }))
        .fallback(get(bundle_file))
        .layer(middleware::from_fn_with_state(state.clone(), host_guard))
        .with_state(state.clone());

    if let Err(e) = axum::serve(listener, app).await {
        state.diag("error", format!("Overlay server stopped: {e}"));
        *state.server_error.write() = Some(e.to_string());
    }
}

async fn host_guard(State(state): State<Shared>, req: Request, next: Next) -> Response {
    let port = state.port.load(Ordering::Relaxed);
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let ok = host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}") || host == "127.0.0.1" || host == "localhost";
    if !ok {
        return (StatusCode::FORBIDDEN, "Forbidden host").into_response();
    }
    next.run(req).await
}

async fn overlay_page(State(state): State<Shared>, RawQuery(query): RawQuery) -> Response {
    let port = state.port.load(Ordering::Relaxed);
    if let Some(dev) = state.dev_url.read().clone() {
        // Development: the bundle is served by Vite; point it back at us and
        // forward every original parameter (token, debug, …).
        let q = query.unwrap_or_default();
        return Redirect::temporary(&format!("{dev}/overlay.html?server=127.0.0.1:{port}&{q}")).into_response();
    }
    serve_bundle(&state, "overlay.html")
}

async fn bundle_file(State(state): State<Shared>, req: Request) -> Response {
    let path = req.uri().path().trim_start_matches('/').to_string();
    if !path.starts_with("assets/") || path.contains("..") {
        return StatusCode::NOT_FOUND.into_response();
    }
    serve_bundle(&state, &path)
}

fn serve_bundle(state: &Shared, path: &str) -> Response {
    let Some(app) = state.app.get() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    match app.asset_resolver().get(path.to_string()) {
        Some(asset) => Response::builder()
            .header(header::CONTENT_TYPE, asset.mime_type())
            .header(header::CACHE_CONTROL, "no-cache")
            .body(Body::from(asset.bytes().to_vec()))
            .unwrap(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn art_file(State(state): State<Shared>, Path((id, file)): Path<(String, String)>) -> Response {
    if !valid_id(&id) || file.contains("..") || file.contains('/') || file.contains('\\') || file.is_empty() {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let path = state.data_dir.join("assets").join(&id).join(&file);
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let mime = mime_guess::from_path(&path).first_or_octet_stream();
            Response::builder()
                .header(header::CONTENT_TYPE, mime.as_ref())
                .header(header::CACHE_CONTROL, "no-cache")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                // SVGs are displayed through <img>, which never runs scripts;
                // this CSP is a second layer if someone opens the URL directly.
                .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; img-src data:")
                .body(Body::from(bytes))
                .unwrap()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn ws_handler(State(state): State<Shared>, Query(q): Query<WsQuery>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    let token_ok = q.token.as_deref() == Some(state.settings.read().token.as_str());
    if !token_ok {
        // Upgrade, then close with 1008 (policy violation) so the overlay can
        // tell the user their URL/token is wrong instead of retrying silently.
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket
                .send(Message::Close(Some(axum::extract::ws::CloseFrame { code: 1008, reason: "invalid token".into() })))
                .await;
        });
    }
    let _ = headers;
    let is_panel = q.role.as_deref() == Some("panel");
    ws.on_upgrade(move |socket| client(socket, state, is_panel))
}

async fn client(socket: WebSocket, state: Shared, is_panel: bool) {
    let counter = if is_panel { &state.panel_clients } else { &state.overlay_clients };
    counter.fetch_add(1, Ordering::SeqCst);
    if !is_panel {
        state.diag("info", "OBS overlay connected");
        if let Some(app) = state.app.get() {
            use tauri::Emitter;
            let _ = app.emit("status-changed", ());
        }
    }
    let mut rx = state.tx.subscribe();
    let (mut sink, mut stream) = socket.split();
    state.pen_resync.store(true, std::sync::atomic::Ordering::SeqCst); // a new overlay needs the current pen state
    let hello = [state.config_message(), state.held_message()];
    let mut ok = true;
    for m in hello {
        if sink.send(Message::Text(m.into())).await.is_err() {
            ok = false;
        }
    }
    if ok {
        loop {
            tokio::select! {
                msg = rx.recv() => match msg {
                    Ok(text) => {
                        if sink.send(Message::Text(text.as_ref().into())).await.is_err() { break; }
                    }
                    Err(RecvError::Lagged(_)) => {
                        // Fell behind: resync instead of replaying stale input.
                        state.pen_resync.store(true, std::sync::atomic::Ordering::SeqCst);
                        let resync = [r#"{"t":"reset"}"#.to_string(), state.config_message(), state.held_message()];
                        for m in resync {
                            if sink.send(Message::Text(m.into())).await.is_err() { break; }
                        }
                    }
                    Err(RecvError::Closed) => break,
                },
                incoming = stream.next() => match incoming {
                    Some(Ok(Message::Ping(p))) => { let _ = sink.send(Message::Pong(p)).await; }
                    Some(Ok(Message::Text(t))) if t.as_str() == "ping" => {
                        if sink.send(Message::Text("{\"t\":\"pong\"}".into())).await.is_err() { break; }
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            }
        }
    }
    counter.fetch_sub(1, Ordering::SeqCst);
    if !is_panel {
        state.diag("info", "OBS overlay disconnected");
        if let Some(app) = state.app.get() {
            use tauri::Emitter;
            let _ = app.emit("status-changed", ());
        }
    }
}
