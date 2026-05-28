# WebUI Test Guide — Task-Centric API Flow

> Hướng dẫn test WebUI sau khi migrate sang task-centric API (`/v1/tasks/{task_id}/*`).
> Tất cả endpoint cũ `/v1/sessions` đã được thay bằng task-centric.
>
> Cập nhật: 2026-05-18

---

## 0. Setup

### 0.1 Chạy WebUI local

```powershell
cd D:\research\ChangAI\web_brower\dev\web_UI_test

# Lần đầu hoặc khi đổi dependency
npm install

# Dev server
npm run dev
# → mở http://localhost:5173 (hoặc port Vite assign)
```

### 0.2 Config `.env.local`

```env
VITE_API_BASE=http://chang-browser-api.dscapp.com
VITE_USER_ID=hiepqn-test
```

→ WebUI gọi thẳng K8s API (đã deploy commit `0f2b5bd` với feature prioritize yaml + query).

### 0.3 Verify API version

```powershell
curl http://chang-browser-api.dscapp.com/v1/health
```

Mong đợi 200 + `workers_alive>=1`.

---

## 1. Smoke test — Mode `scenario` (DB lookup, không LLM)

**Mục đích**: Verify cơ bản task-centric flow hoạt động.

### Bước:
1. Mở WebUI → tab default
2. Quan sát panel **Task info** ở sidebar (mới):
   - Task ID dạng `t-<12hex>` (auto-gen khi load)
   - Iter `0`, chưa có cancel
3. Run mode: `scenario` (default)
4. Chọn `chang_login` từ dropdown
5. Điền email + password
6. Nhấn `▶ Chạy Agent`

### Pass criteria:
- ✅ Chat panel báo `Iter 1 — session <8hex>… queue=N` (lưu ý có chữ "Iter 1")
- ✅ Task info hiển thị `Iter 1`
- ✅ SSE stream events đến đều
- ✅ Session done → status "Hoàn thành sau Xs"
- ✅ Network tab DevTools thấy:
  - `POST /v1/tasks/t-xxx/run` (KHÔNG phải `/v1/sessions`)
  - `EventSource /v1/tasks/t-xxx/stream`

---

## 2. Test Mode `query` — LLM gen YAML

**Mục đích**: Verify response trả `scenario_yaml` + `generated_from_query=true`.

### Bước:
1. Nhấn `🆕 New task` để reset task_id
2. Chọn Run mode: `query`
3. Gõ query: `"Tìm giá iPhone 15 Pro Max trên FPT Shop"`
4. (Optional) Site hint: `fptshop.com.vn`
5. Nhấn `🤖 LLM gen + Run`

### Pass criteria:
- ✅ Chat báo: `LLM (gpt-4o-mini) gen XXX tokens output → YAML sẵn ở panel dưới`
- ✅ Panel `Generated YAML` hiển thị YAML đã gen (có button `📋 Copy`, `✏️ Edit`)
- ✅ Iteration = 1
- ✅ Network tab DevTools POST body: `{"query": "...", "query_site_hint": "..."}`
- ✅ Response body: `generated_from_query: true`, `scenario_yaml: "id: _q_...\n..."`, `model_used: "gpt-4o-mini"`, `tokens_in/out` > 0

---

## 3. Test "User sửa YAML rồi re-run" — Core flow

**Mục đích**: Verify auto-cancel prev iteration + iteration counter increment + stream auto-attach iter mới.

### Bước:
1. **KHÔNG bấm New task** — giữ cùng task_id để test grouping
2. Nhấn `✏️ Edit` ở panel Generated YAML — YAML copy sang ô paste, mode auto-switch sang `yaml`
3. Sửa 1 chỗ trong textarea (vd đổi text search)
4. Nhấn `▶ Run YAML`

### Pass criteria:
- ✅ Chat báo `Iter 2 — session <8hex>… (đã cancel 1 iter cũ)` ← chữ "Iter 2" + cancelled prev
- ✅ Task info: `Iter 2 · Auto-cancelled 1 iter cũ`
- ✅ Stream cũ của iter 1 có thể đã emit `cancelled` event (nếu iter 1 đang chạy)
- ✅ Stream mới tự attach iter 2 (không cần reload page)
- ✅ Network tab: POST `/v1/tasks/t-xxx/run` với `scenario_yaml` trong body
- ✅ Response: `iteration: 2`, `cancelled_prev_count: 1`, `scenario_yaml: null` (vì client đã có)

### Bước 5 (test thêm tiếp): sửa lần 2
- Lần sửa thứ 2 → iter 3, `cancelled_prev_count: 1` (cancel iter 2 vừa start)

---

## 4. Test feature mới — Gửi cả `query` + `scenario_yaml`

**Mục đích**: Verify backend prioritize `scenario_yaml`, ignore `query` (commit `0f2b5bd`).

### Bước test bằng curl (UI không có UX cho case này):

```bash
TASK_ID="t-test-both-$(openssl rand -hex 4)"

curl -X POST "http://chang-browser-api.dscapp.com/v1/tasks/${TASK_ID}/run" \
  -H "Content-Type: application/json" \
  -H "X-User-Id: hiepqn-test" \
  -d '{
    "query": "Query này sẽ bị ignore",
    "scenario_yaml": "id: my_test\nmode: flow\nstart_url: https://www.google.com\nmax_steps_default: 3\nsteps:\n  - action: goto\n    url: https://www.google.com\n",
    "max_steps": 5
  }' | jq
```

### Pass criteria response:
```json
{
  "session_id": "...",
  "task_id": "t-test-both-xxxx",
  "iteration": 1,
  "cancelled_prev_count": 0,
  "generated_from_query": false,    // ← KHÔNG gọi LLM
  "scenario_yaml": null,             // ← Không echo lại (Sup Agent đã có)
  "scenario_id": null,
  "model_used": null,
  "tokens_in": null,
  "tokens_out": null,
  "status": "queued",
  "mode": "sse",
  "queue_position": 1,
  "stream_url": "/v1/sessions/.../stream",
  "created_at": ""
}
```

### Verify log K8s:
```bash
kubectl -n <ns> logs -l app=chang-browser-api --tail=50 | grep "Both scenario_yaml + query"
# Expect: INFO line "[task=t-test-both-xxxx] Both scenario_yaml + query set → use scenario_yaml, ignore query"
```

---

## 5. Test edge case — YAML invalid + có query kèm

**Mục đích**: Verify fail-fast 422 + warning log (KHÔNG fallback LLM gen).

```bash
TASK_ID="t-test-invalid-$(openssl rand -hex 4)"

curl -X POST "http://chang-browser-api.dscapp.com/v1/tasks/${TASK_ID}/run" \
  -H "Content-Type: application/json" \
  -H "X-User-Id: hiepqn-test" \
  -d '{
    "query": "Backup query nếu YAML hỏng",
    "scenario_yaml": "id: invalid yaml ::: not parseable",
    "max_steps": 5
  }' | jq
```

### Pass criteria:
- ✅ HTTP 422
- ✅ Detail: `"YAML inline parse fail: ..."` (KHÔNG fallback gen từ query)
- ✅ K8s log thấy: `WARNING [task=t-test-invalid-xxxx] YAML invalid + có query='Backup query...' → fail-fast 422`

---

## 6. Test resume / ask_user flow

**Mục đích**: Verify `/v1/tasks/{task_id}/resume` thay `/v1/sessions/{sid}/resume`.

### Bước:
1. Chạy scenario có `ask_user` step (vd `chang_login` không truyền OTP — đợi step `ask` user)
2. Khi UI hiện ô ask, gõ answer rồi gửi
3. DevTools Network: thấy `POST /v1/tasks/t-xxx/resume` (không phải session-level)
4. Worker tiếp tục → done

### Pass criteria:
- ✅ POST endpoint là `/v1/tasks/{task_id}/resume`
- ✅ Body: `{"answer": "..."}`
- ✅ Response 200: `{"status": "resumed", "session_id": "..."}`

---

## 7. Test cancel / reset

### 7.1 Reset (cancel iter latest, giữ task_id)
- Nhấn `🔄 Reset` khi đang running
- Network thấy `POST /v1/tasks/{task_id}/cancel`
- Task info giữ nguyên task_id + iter cũ → có thể run lại iter 2 cùng task

### 7.2 New task (cancel iter latest + tạo task_id mới)
- Nhấn `🆕 New task` → task_id reset, iter về 0
- Mô phỏng "User mở conversation mới" trong Sup Agent

---

## 8. Test A/B parallel (SessionPanel multi-tab)

**Mục đích**: Verify mỗi panel có task_id riêng, chạy song song không conflict.

### Bước:
1. Mở tab `Multi Panel` (nếu có button toggle trong App)
2. 2-3 panel: mỗi panel hiển thị `t-xxxx · iter N` ở header
3. Click `▶ Chạy` ở từng panel — chạy đồng thời
4. Verify từng panel có task_id khác nhau (hover header tooltip)
5. Cancel 1 panel → các panel khác KHÔNG bị ảnh hưởng

---

## 9. Verify response qua DevTools

Khi POST `/v1/tasks/{task_id}/run`, response JSON cần có **mọi** field sau:

| Field | Mode `query` | Mode `yaml` | Mode `scenario` |
|---|---|---|---|
| `session_id` | UUID | UUID | UUID |
| `task_id` | `t-xxx` (từ URL) | `t-xxx` | `t-xxx` |
| `iteration` | 1, 2, 3... | 1, 2, 3... | 1, 2, 3... |
| `cancelled_prev_count` | int | int | int |
| `status` | "queued" | "queued" | "queued" |
| `mode` | "sse" \| "callback" | — | — |
| `stream_url` | session-level (legacy) | — | — |
| `queue_position` | int | int | int |
| `generated_from_query` | **true** | false | false |
| `scenario_yaml` | YAML đã gen | **null** | **null** |
| `scenario_id` | `_q_xxx` | null | null |
| `model_used` | "gpt-4o-mini" | null | null |
| `tokens_in/out` | int | null | null |

⚠️ `stream_url` trả về **session-level** (`/v1/sessions/.../stream`) — UI cũ. WebUI mới **ignore** field này và mở `/v1/tasks/{task_id}/stream`. Backend Sup Agent **không nên rely** vào field này nữa.

---

## 10. Common pitfalls

| Triệu chứng | Nguyên nhân | Fix |
|---|---|---|
| 404 `/v1/tasks/.../run` | API chưa deploy commit task-centric | Check `kubectl rollout` chang-browser-api deployment |
| 422 `Chỉ được set 1 trong 2 field` | API CŨ còn deploy (chưa pull `0f2b5bd`) | Force redeploy hoặc check pod image tag |
| Stream nhận `cancelled` ngay sau khi POST | Đúng — auto-cancel iter cũ. WebUI tự attach iter mới qua URL mới | Bình thường, không phải lỗi |
| `iter 0` mãi không tăng | API trả `iteration: undefined` → fallback 0. Check deploy đúng version | Pull lại image hoặc xem log JSON response |
| `cancelled_prev_count > 0` không mong đợi | Task_id trùng với run cũ | Bấm `🆕 New task` |

---

## 11. Checklist 1 lượt regression test

Sau khi deploy, lướt 1 lần:

```
□ /v1/tasks/{tid}/run với mode scenario → iter 1
□ /v1/tasks/{tid}/stream nhận đủ events step/done
□ /v1/tasks/{tid}/run lần 2 → iter 2, cancelled_prev_count=1
□ /v1/tasks/{tid}/resume khi ask_user → worker tiếp
□ /v1/tasks/{tid}/cancel khi running → worker exit graceful
□ Mode query → response có scenario_yaml + generated_from_query=true
□ Mode query + scenario_yaml cùng có → bỏ qua query (log INFO server)
□ YAML invalid + có query kèm → 422 + log WARNING (không fallback LLM)
□ DevTools: KHÔNG còn request đến /v1/sessions/{sid}/* (chỉ admin endpoints dùng)
□ Multi-panel: mỗi panel task_id riêng, không conflict
```

---

## 12. Reference

- `docs/MIGRATION_SUP_AGENT.md` — Migration guide cho team backend
- `docs/GUIDE_API_INTEGRATION.md` — Full API reference (776 dòng)
- API repo: `gitlab.dsc.com/fpl/aichatbot/chang-browser-api` branch `dev`
- WebUI repo: dev/web_UI_test (chưa có Git riêng, sync qua dev/deploy_server)
- Latest API commit: `0f2b5bd` — prioritize scenario_yaml over query
