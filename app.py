"""
web_UI_test/app.py - Streamlit UI test cho ai_tool_web API (v1).

Chạy: streamlit run app.py
API server phải đang chạy tại API_URL (mặc định http://localhost:8000)
"""

import json
import time
import requests
import streamlit as st

DEFAULT_API_URL = "http://localhost:8000"

st.set_page_config(page_title="AI Tool Web — Test UI", layout="wide")
st.title("AI Tool Web — Test UI")

# ── Sidebar ────────────────────────────────────────────────────────────────────

with st.sidebar:
    st.header("Cấu hình")
    api_url = st.text_input("API URL", value=DEFAULT_API_URL)

    st.divider()
    if st.button("Kiểm tra kết nối"):
        try:
            r = requests.get(f"{api_url}/v1/health", timeout=5)
            st.success(f"OK — {r.json()}") if r.ok else st.error(f"HTTP {r.status_code}")
        except Exception as e:
            st.error(f"Lỗi: {e}")

    st.divider()
    st.subheader("Credentials")
    email = st.text_input("Email", placeholder="user@fpt.com.vn")
    password = st.text_input("Password", type="password")

    st.divider()
    st.subheader("Tuỳ chọn")
    scenario = st.selectbox("Scenario", ["chang_login", "custom"])
    max_steps = st.slider("Số bước tối đa", 3, 30, 20)
    goal = url_input = None
    if scenario == "custom":
        goal = st.text_area("Goal", value="Login to the website", height=60)
        url_input = st.text_input("URL", value="https://chang.fpt.net")
    else:
        st.caption("Dùng `run_chang_login_autonomous` với Azure SSO goal")

# ── Session state ──────────────────────────────────────────────────────────────

for key, default in [
    ("session_id", None), ("steps", []), ("is_blocked", False),
    ("running", False), ("finished", False), ("_api_url", DEFAULT_API_URL),
]:
    if key not in st.session_state:
        st.session_state[key] = default

st.session_state["_api_url"] = api_url

# ── Helpers ────────────────────────────────────────────────────────────────────

ACTION_EMOJI = {"click": "👆", "type": "⌨️", "wait": "⏳", "ask": "🙋", "done": "✅"}


def _render_step(step: dict):
    action_type = step.get("action", "?")
    emoji = ACTION_EMOJI.get(action_type, "🔹")
    url = step.get("url_before", "")[:60]
    label = f"Step {step.get('step','?')} {emoji} `{action_type.upper()}` — {url}"

    with st.expander(label, expanded=(action_type in ("ask", "done", "error"))):
        col1, col2 = st.columns([1, 1])
        with col1:
            ss_url = step.get("screenshot_url")
            if ss_url:
                try:
                    img_r = requests.get(
                        f"{st.session_state['_api_url']}{ss_url}", timeout=10
                    )
                    if img_r.ok:
                        st.image(img_r.content, use_container_width=True)
                except Exception:
                    st.caption("_(ảnh không tải được)_")
            else:
                st.caption("_(không có ảnh)_")
        with col2:
            st.markdown(f"**Action:** `{action_type}`")
            if step.get("ref"):
                st.markdown(f"**Ref:** `{step['ref']}`")
            if step.get("reason"):
                st.info(f"💬 {step['reason']}")
            if step.get("url_after") and step.get("url_after") != step.get("url_before"):
                st.write(f"🌐 `{step['url_before']}` → `{step['url_after']}`")
            if step.get("message"):
                st.write(f"📝 {step['message']}")
            if step.get("has_error"):
                st.error(f"⚠️ {step['error']}")
            if step.get("visual_fallback_used"):
                st.warning("📷 Visual fallback dùng")

# ── Run controls ───────────────────────────────────────────────────────────────

col1, col2 = st.columns([1, 5])
with col1:
    run_clicked = st.button("▶ Chạy", type="primary", disabled=st.session_state.running)
with col2:
    if st.button("🔄 Reset"):
        if st.session_state.session_id:
            try:
                requests.post(
                    f"{api_url}/v1/sessions/{st.session_state.session_id}/cancel",
                    timeout=5,
                )
            except Exception:
                pass
        st.session_state.update({
            "session_id": None, "steps": [], "is_blocked": False,
            "running": False, "finished": False,
        })
        st.rerun()

st.divider()

# ── Hiển thị steps đã lưu ─────────────────────────────────────────────────────

if st.session_state.steps:
    for step in st.session_state.steps:
        _render_step(step)

# ── Ask / Resume form ──────────────────────────────────────────────────────────

if st.session_state.is_blocked and st.session_state.session_id:
    last = st.session_state.steps[-1] if st.session_state.steps else {}
    question = last.get("message") or last.get("reason") or "Agent cần thêm thông tin"
    st.warning(f"**🙋 Agent hỏi:** {question}")

    with st.form("ask_form"):
        answer = st.text_input("Câu trả lời")
        submitted = st.form_submit_button("Gửi trả lời", type="primary")

    if submitted and answer:
        try:
            r = requests.post(
                f"{api_url}/v1/sessions/{st.session_state.session_id}/resume",
                json={"answer": answer},
                timeout=10,
            )
            if r.ok:
                st.session_state.is_blocked = False
                st.session_state.running = True
                st.rerun()
            else:
                st.error(f"Resume lỗi: {r.text}")
        except Exception as e:
            st.error(f"Lỗi kết nối: {e}")

# ── Polling khi đang chạy ──────────────────────────────────────────────────────

if st.session_state.running and st.session_state.session_id:
    try:
        status_r = requests.get(
            f"{api_url}/v1/sessions/{st.session_state.session_id}",
            timeout=5,
        )
        if status_r.ok:
            s = status_r.json()
            st.caption(f"⏳ `{s['status']}` — Step {s['current_step']}/{s['max_steps']}")

            if s["status"] == "blocked":
                st.session_state.is_blocked = True
                st.session_state.running = False
                st.rerun()
            elif s["status"] in ("completed", "error", "cancelled"):
                st.session_state.running = False
                st.session_state.finished = True
                if s["status"] == "completed":
                    st.success(f"✅ Hoàn thành sau {s.get('duration_seconds', '?')}s")
                elif s["status"] == "error":
                    st.error("Agent gặp lỗi. Xem steps ở trên.")
                st.rerun()
            else:
                time.sleep(2)
                st.rerun()
    except Exception as e:
        st.error(f"Polling lỗi: {e}")
        st.session_state.running = False

# ── Start ──────────────────────────────────────────────────────────────────────

if run_clicked:
    st.session_state.steps = []
    st.session_state.is_blocked = False
    st.session_state.running = True
    st.session_state.finished = False

    context = {}
    if email:
        context["email"] = email
    if password:
        context["password"] = password

    payload = {
        "scenario": scenario,
        "goal": goal,
        "url": url_input,
        "context": context or None,
        "max_steps": max_steps,
    }

    steps_container = st.container()

    try:
        # 1. Tạo session
        cr = requests.post(f"{api_url}/v1/sessions", json=payload, timeout=30)
        if not cr.ok:
            st.error(f"Tạo session lỗi: {cr.status_code} — {cr.text}")
            st.session_state.running = False
            st.stop()

        sess_data = cr.json()
        st.session_state.session_id = sess_data["session_id"]
        st.info(f"Session: `{sess_data['session_id']}`")

        # 2. SSE stream — nhận live steps
        with requests.get(
            f"{api_url}{sess_data['stream_url']}",
            stream=True,
            timeout=600,
        ) as resp:
            current_event_type = "step"
            for raw in resp.iter_lines():
                if not raw:
                    continue
                line = raw.decode() if isinstance(raw, bytes) else raw

                # Parse SSE event type
                if line.startswith("event:"):
                    current_event_type = line[6:].strip()
                    continue
                if not line.startswith("data:"):
                    continue

                payload_str = line[5:].strip()
                if not payload_str or payload_str == "{}":
                    continue

                ev = json.loads(payload_str)

                if current_event_type == "heartbeat":
                    continue

                if current_event_type in ("step", "ask", "done"):
                    st.session_state.steps.append({**ev, "action": ev.get("action", current_event_type)})
                    with steps_container:
                        _render_step(st.session_state.steps[-1])

                    if current_event_type == "ask":
                        st.session_state.is_blocked = True
                        st.session_state.running = False
                        break

                    if current_event_type == "done":
                        st.session_state.running = False
                        st.session_state.finished = True
                        st.success("✅ Hoàn thành!")
                        break

                elif current_event_type == "error":
                    st.error(f"[{ev.get('code')}] {ev.get('message')}")
                    st.session_state.running = False
                    break

                current_event_type = "step"  # reset cho event tiếp theo

    except Exception as e:
        st.error(f"Lỗi: {e}")
        st.session_state.running = False
