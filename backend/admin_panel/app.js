// LiwaGo — админка. Без сборки и зависимостей: обычный JS, отдаётся бэкендом по /panel/.
// Безопасность: пользовательский текст (имена, комментарии жалоб, текст чеков) вставляется только через
// textContent — innerHTML в файле не используется. Токен хранится в sessionStorage этой вкладки.
"use strict";

const API = "/api/v1";
const $ = (id) => document.getElementById(id);
let TOKEN = sessionStorage.getItem("liwago_admin_token") || "";

// ───────────── DOM ─────────────
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const DUBAI = { timeZone: "Asia/Dubai", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" };
const dt = (s) => (s ? new Date(s).toLocaleString("ru-RU", DUBAI) : "—");
const aed = (fils) => (fils == null ? "—" : (fils / 100).toLocaleString("ru-RU", { minimumFractionDigits: 2 }) + " AED");
// Короткий id; клик копирует полный.
const shortId = (id) => (id ? h("span", { class: "mono", title: id + " — нажмите, чтобы скопировать", style: "cursor:copy;border-bottom:1px dotted",
  onclick: (e) => { e.stopPropagation(); navigator.clipboard?.writeText(id).then(() => toast("id скопирован")); } }, String(id).slice(0, 8)) : "—");
const yes = (b) => (b ? "да" : "нет");
const STATUS_TONE = {
  published: "ok", active: "ok", verified: "ok", accepted: "ok", approved: "ok", action_taken: "ok",
  draft: "warn", pending: "warn", pending_review: "warn", open: "warn", flagged: "warn",
  archived: "", dismissed: "", withdrawn: "", hidden: "bad", rejected: "bad", suspended: "bad", banned: "bad", deleted: "bad",
};
const pill = (s) => h("span", { class: "pill " + (STATUS_TONE[s] ?? "") }, s ?? "—");

function toast(msg, bad = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (bad ? " bad" : "");
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), bad ? 7000 : 3000);
}

// ───────────── API ─────────────
class ApiErr extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

async function api(method, path, body, { form } = {}) {
  const headers = { Authorization: "Bearer " + TOKEN };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const r = await fetch(API + path, { method, headers, body: payload, cache: "no-store" });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const e = data?.error || {};
    const msg = r.status === 404 && path.match(/^\/(admin|mod)\b/) && !e.message ? "Нет доступа или не найдено" : e.message || r.statusText;
    throw new ApiErr(r.status, e.code || String(r.status), msg, e.details);
  }
  return data;
}

function errText(e) {
  if (!(e instanceof ApiErr)) return String(e.message || e);
  let s = `${e.code}: ${e.message}`;
  const errs = e.details?.errors;
  if (Array.isArray(errs)) s += "\n" + errs.map((x) => `• ${(x.loc || []).slice(1).join(".") || "body"}: ${x.msg}`).join("\n");
  else if (e.details && Object.keys(e.details).length) s += "\n" + JSON.stringify(e.details);
  return s;
}

async function run(fn, okMsg) {
  try {
    const res = await fn();
    if (okMsg) toast(okMsg);
    return res;
  } catch (e) {
    if (e instanceof ApiErr && e.status === 401) return logout();
    toast(errText(e), true);
    throw e;
  }
}

async function blobUrl(path) {
  const r = await fetch(API + path, { headers: { Authorization: "Bearer " + TOKEN }, cache: "no-store" });
  if (!r.ok) throw new ApiErr(r.status, String(r.status), r.status === 404 ? "Фото нет (хранится 14 дней)" : r.statusText);
  return URL.createObjectURL(await r.blob());
}

// ───────────── модальные окна ─────────────
function modal(title, ...content) {
  $("modal-title").textContent = title;
  $("modal-body").replaceChildren(...content.flat());
  const d = $("modal");
  if (!d.open) d.showModal();
  return d;
}
const closeModal = () => $("modal").open && $("modal").close();
$("modal").addEventListener("close", () => {
  for (const img of $("modal-body").querySelectorAll("img[src^='blob:']")) URL.revokeObjectURL(img.src);
});

// Форма в модальном окне. fields: [{name, label, type, options, value, required, hint}] → Promise<значения | null>
function ask(title, fields, { submit = "Сохранить", danger = false, intro } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const inputs = {};
    const err = h("p", { class: "error", hidden: true });
    const rows = fields.map((f) => {
      let input;
      if (f.type === "select")
        input = h("select", { required: f.required }, f.options.map(([v, t]) => h("option", { value: v, selected: v === f.value }, t)));
      else if (f.type === "textarea") input = h("textarea", { value: f.value ?? "", required: f.required, spellcheck: false });
      else if (f.type === "checkbox") input = h("input", { type: "checkbox", checked: !!f.value });
      else input = h("input", { type: f.type || "text", value: f.value ?? "", required: f.required, placeholder: f.placeholder, accept: f.accept, min: f.min });
      inputs[f.name] = input;
      if (f.type === "checkbox") return h("label", { class: "row" }, input, f.label);
      return h("label", {}, f.label, input, f.hint && h("span", { class: "muted" }, f.hint));
    });
    const form = h("form", { class: "cards" }, intro && h("p", { class: "muted" }, intro), rows, err,
      h("div", { class: "modal-actions" },
        h("button", { type: "button", onclick: () => closeModal() }, "Отмена"),
        h("button", { type: "submit", class: danger ? "bad" : "primary" }, submit)));
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const out = {};
      for (const f of fields) {
        const i = inputs[f.name];
        out[f.name] = f.type === "checkbox" ? i.checked : f.type === "file" ? i.files[0] : i.value.trim();
      }
      if (f_check(out)) return;
      done = true;
      closeModal();
      resolve(out);
    });
    function f_check(out) {
      for (const f of fields) if (f.validate) {
        const m = f.validate(out[f.name]);
        if (m) { err.textContent = m; err.hidden = false; return true; }
      }
      return false;
    }
    const d = modal(title, form);
    d.addEventListener("close", () => !done && resolve(null), { once: true });
    setTimeout(() => form.querySelector("input,select,textarea")?.focus(), 30);
  });
}

// Редактор JSON: создание и правка контента. onSave(obj) должен бросить ошибку, чтобы окно осталось открытым.
function jsonEditor(title, obj, onSave, hint) {
  const ta = h("textarea", { value: JSON.stringify(obj, null, 2), spellcheck: false });
  const err = h("pre", { class: "error mono", hidden: true });
  const save = h("button", { class: "primary" }, "Сохранить");
  save.onclick = async () => {
    let parsed;
    try { parsed = JSON.parse(ta.value); } catch (e) { err.textContent = "Неверный JSON: " + e.message; err.hidden = false; return; }
    save.disabled = true;
    try {
      await onSave(parsed);
      closeModal();
    } catch (e) {
      if (e instanceof ApiErr && e.status === 401) return logout();
      err.textContent = errText(e);
      err.hidden = false;
    } finally { save.disabled = false; }
  };
  modal(title, hint && h("p", { class: "muted" }, hint), ta, err,
    h("div", { class: "modal-actions" }, h("button", { onclick: closeModal }, "Отмена"), save));
}

async function showPhoto(title, path) {
  const url = await run(() => blobUrl(path));
  modal(title, h("img", { class: "photo", src: url, alt: title }));
}

// ───────────── таблица ─────────────
function table(cols, rows, actions) {
  if (!rows.length) return h("div", { class: "table-wrap" }, h("div", { class: "empty" }, "Пусто"));
  return h("div", { class: "table-wrap" }, h("table", {},
    h("thead", {}, h("tr", {}, cols.map((c) => h("th", {}, c[0])), actions && h("th", {}))),
    h("tbody", {}, rows.map((r) => h("tr", {},
      cols.map((c) => h("td", {}, c[1](r) ?? "—")),
      actions && h("td", { class: "actions" }, actions(r)))))));
}
const btn = (label, onclick, cls = "small") => h("button", { class: cls, onclick }, label);

function filterSelect(options, value, onchange) {
  return h("select", { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h("option", { value: v, selected: v === value }, t)));
}

// ───────────── навигация ─────────────
const VIEWS = [];
const state = {}; // фильтры разделов между перерисовками
let current = null;
const view = (group, id, title, render, badge) => VIEWS.push({ group, id, title, render, badge });

function buildNav() {
  const nav = $("nav");
  nav.replaceChildren();
  let group = null;
  for (const v of VIEWS) {
    if (v.group !== group) { group = v.group; nav.append(h("div", { class: "nav-group" }, group)); }
    v.el = h("button", { class: "nav-item", onclick: () => go(v.id) }, h("span", {}, v.title), v.badgeEl = h("span", { class: "badge", hidden: true }));
    nav.append(v.el);
  }
}

async function go(id) {
  closeModal();
  current = VIEWS.find((v) => v.id === id) || VIEWS[0];
  location.hash = current.id;
  for (const v of VIEWS) v.el.classList.toggle("active", v === current);
  await render();
}

async function render() {
  const v = current;
  $("title").textContent = v.title;
  $("toolbar").replaceChildren();
  $("view").replaceChildren(h("div", { class: "muted" }, "Загрузка…"));
  try {
    const nodes = await v.render();
    if (current === v) $("view").replaceChildren(...[nodes].flat());
  } catch (e) {
    if (e instanceof ApiErr && e.status === 401) return logout();
    $("view").replaceChildren(h("div", { class: "card error" }, errText(e)));
  }
  refreshBadges();
}
const toolbar = (...nodes) => $("toolbar").replaceChildren(...nodes);

async function refreshBadges() {
  try {
    const d = await api("GET", "/admin/dashboard");
    const q = d.queues;
    for (const v of VIEWS) if (v.badge) {
      const n = q[v.badge] || 0;
      v.badgeEl.textContent = n;
      v.badgeEl.hidden = !n;
    }
  } catch { /* не мешаем работе раздела */ }
}

// ═════════════ МОДЕРАЦИЯ ═════════════
const REJECT_RECEIPT = [["unreadable", "не читается"], ["not_partner", "не партнёр"], ["duplicate", "дубликат"], ["fraud", "мошенничество"], ["other", "другое"]];
const REJECT_CHECKIN = [["fake_gps", "подмена GPS"], ["fraud", "мошенничество"], ["other", "другое"]];

let BUSINESSES = null;
async function businessOptions() {
  BUSINESSES ??= (await api("GET", "/admin/businesses")).items;
  return BUSINESSES.map((b) => [b.id, b.place_name + (b.status !== "active" ? ` (${b.status})` : "")]);
}

view("Модерация", "receipts", "Чеки", async () => {
  const st = (state.receipts ??= "pending_review");
  toolbar(filterSelect([["pending_review", "На проверке"], ["verified", "Принятые"], ["rejected", "Отклонённые"]], st, (v) => { state.receipts = v; render(); }));
  const { items } = await api("GET", `/mod/receipts?status=${st}`);
  return table([
    ["Загружен", (r) => dt(r.created_at)],
    ["Продавец на чеке", (r) => r.merchant_name],
    ["Бизнес", (r) => r.business_name || h("span", { class: "pill warn" }, "не узнан")],
    ["Сумма", (r) => aed(r.amount_fils)],
    ["Дата покупки", (r) => dt(r.purchased_at)],
    ["Позиции", (r) => r.items.length ? r.items.slice(0, 4).map((i) => i.name).join(", ") + (r.items.length > 4 ? "…" : "") : "—"],
    ["Причина", (r) => r.review_reason],
    ["XP", (r) => r.xp_awarded],
    ["Статус", (r) => pill(r.status)],
  ], items, (r) => [
    btn("Фото", () => showPhoto("Чек", `/mod/receipts/${r.id}/photo`)),
    r.status === "pending_review" && btn("Принять", async () => {
      const body = { approve: true };
      if (!r.business_id) {
        const v = await ask("Чей это чек?", [{ name: "business_id", label: "Бизнес", type: "select", options: await businessOptions() }],
          { submit: "Принять", intro: `На чеке: «${r.merchant_name || "?"}». Продавец не узнан автоматически.` });
        if (!v) return;
        body.business_id = v.business_id;
      }
      await run(() => api("POST", `/mod/receipts/${r.id}/review`, body), "Чек принят");
      render();
    }, "small ok"),
    r.status === "pending_review" && btn("Отклонить", async () => {
      const v = await ask("Отклонить чек", [{ name: "reason", label: "Причина", type: "select", options: REJECT_RECEIPT }], { submit: "Отклонить", danger: true });
      if (!v) return;
      await run(() => api("POST", `/mod/receipts/${r.id}/review`, { approve: false, reason: v.reason }), "Чек отклонён");
      render();
    }, "small bad"),
  ]);
}, "receipts_pending");

view("Модерация", "checkins", "Чекины", async () => {
  const st = (state.checkins ??= "pending");
  toolbar(filterSelect([["pending", "Ждут проверки"], ["flagged", "Подозрительные"], ["all", "Все"]], st, (v) => { state.checkins = v; render(); }));
  const { items } = await api("GET", `/mod/checkins?only=${st}`);
  return table([
    ["Время", (r) => dt(r.recorded_at)],
    ["Место", (r) => r.place_name],
    ["Игрок", (r) => shortId(r.user_id)],
    ["Способ", (r) => r.method],
    ["До точки", (r) => r.distance_m + " м"],
    ["Точность", (r) => "±" + r.accuracy_m + " м"],
    ["Флаги", (r) => r.flags.length ? r.flags.map((f) => h("span", { class: "pill warn" }, f)) : "—"],
    ["Статус", (r) => pill(r.status)],
  ], items, (r) => [
    r.has_photo && btn("Фото", () => showPhoto("Фото визита", `/mod/checkins/${r.id}/photo`)),
    r.status === "pending" && btn("Принять", async () => {
      await run(() => api("POST", `/mod/checkins/${r.id}/review`, { approve: true }), "Чекин принят");
      render();
    }, "small ok"),
    r.status === "pending" && btn("Отклонить", async () => {
      const v = await ask("Отклонить чекин", [{ name: "reason", label: "Причина", type: "select", options: REJECT_CHECKIN }], { submit: "Отклонить", danger: true });
      if (!v) return;
      await run(() => api("POST", `/mod/checkins/${r.id}/review`, { approve: false, reason: v.reason }), "Чекин отклонён");
      render();
    }, "small bad"),
  ]);
}, "checkins_pending");

view("Модерация", "reports", "Жалобы", async () => {
  const st = (state.reports ??= "open");
  toolbar(filterSelect([["open", "Открытые"], ["action_taken", "Меры приняты"], ["dismissed", "Отклонённые"]], st, (v) => { state.reports = v; render(); }));
  const { items } = await api("GET", `/mod/reports?status=${st}`);
  if (!items.length) return h("div", { class: "card empty" }, "Жалоб нет");
  return h("div", { class: "cards" }, items.map((g) => h("div", { class: "card" },
    h("div", { class: "row", style: "justify-content:space-between;align-items:center" },
      h("h3", {}, ({ route: "Маршрут: ", place: "Место: ", comment: "Комментарий: " })[g.target_type] + (g.title || "удалён")),
      h("div", { class: "row" }, pill(g.target_status), h("span", { class: "badge" }, g.reports_count))),
    h("div", { class: "kv" },
      h("span", { class: "k" }, "Причины"), h("span", {}, Object.entries(g.reasons).map(([k, n]) => `${k} × ${n}`).join(", ")),
      h("span", { class: "k" }, "Первая жалоба"), h("span", {}, dt(g.first_reported_at)),
      g.author_id && [h("span", { class: "k" }, "Автор"), h("span", {}, shortId(g.author_id))],
      h("span", { class: "k" }, "id объекта"), h("span", { class: "mono" }, g.target_id)),
    g.comments.length > 0 && h("ul", {}, g.comments.map((c) => h("li", {}, h("span", { class: "muted" }, c.reason + ": "), c.comment))),
    h("div", { class: "row", style: "margin-top:10px" },
      st === "open" && btn("Меры приняты", async () => {
        const fields = [{ name: "note", label: "Заметка (необязательно)" }];
        if (g.target_type === "route") fields.unshift({ name: "hide_route", label: "Скрыть маршрут (автор получит уведомление)", type: "checkbox", value: true });
        if (g.target_type === "comment") fields.unshift({ name: "hide_comment", label: "Скрыть комментарий (автор получит уведомление)", type: "checkbox", value: true });
        const v = await ask("Закрыть жалобы: меры приняты", fields, { submit: "Закрыть" });
        if (!v) return;
        await run(() => api("POST", "/mod/reports/resolve", { target_type: g.target_type, target_id: g.target_id, resolution: "action_taken", hide_route: v.hide_route || undefined, hide_comment: v.hide_comment || undefined, note: v.note || undefined }), "Жалобы закрыты");
        render();
      }, "small ok"),
      st === "open" && btn("Отклонить жалобы", async () => {
        const v = await ask("Отклонить все жалобы на объект", [{ name: "note", label: "Заметка (необязательно)" }], { submit: "Отклонить", danger: true });
        if (!v) return;
        await run(() => api("POST", "/mod/reports/resolve", { target_type: g.target_type, target_id: g.target_id, resolution: "dismissed", note: v.note || undefined }), "Жалобы отклонены");
        render();
      }, "small"),
      g.target_type === "route" && g.target_status === "published" && btn("Скрыть маршрут", async () => {
        await run(() => api("POST", `/mod/routes/${g.target_id}/hide`), "Маршрут скрыт");
        render();
      }, "small bad"),
      g.target_type === "route" && g.target_status === "hidden" && btn("Вернуть маршрут", async () => {
        await run(() => api("POST", `/mod/routes/${g.target_id}/restore`), "Маршрут возвращён");
        render();
      }, "small"),
      g.author_id && btn("Автор", () => openUser(g.author_id), "small")),
  )));
}, "reports_open_targets");

async function banUser(userId, name) {
  const v = await ask(`Забанить${name ? " " + name : ""}`, [
    !userId && { name: "user_id", label: "id пользователя", required: true },
    { name: "reason", label: "Причина (видна в журнале)", required: true, validate: (x) => x.length < 3 && "Причина — от 3 символов" },
    { name: "days", label: "Дней (пусто — бессрочно)", type: "number", min: 1 },
  ].filter(Boolean), { submit: "Забанить", danger: true });
  if (!v) return false;
  const id = userId || v.user_id;
  await run(() => api("POST", `/mod/users/${id}/ban`, { reason: v.reason, days: v.days ? Number(v.days) : undefined }), "Забанен");
  return true;
}
async function unbanUser(userId) {
  const v = await ask("Разбанить", [{ name: "note", label: "Заметка (необязательно)" }], { submit: "Разбанить" });
  if (!v) return false;
  await run(() => api("POST", `/mod/users/${userId}/unban`, { note: v.note || undefined }), "Разбанен");
  return true;
}

view("Модерация", "bans", "Баны", async () => {
  const st = (state.bans ??= "true");
  toolbar(
    filterSelect([["true", "Действующие"], ["false", "Вся история"]], st, (v) => { state.bans = v; render(); }),
    btn("Забанить по id", async () => (await banUser()) && render(), "primary"));
  const { items } = await api("GET", `/mod/bans?active=${st}`);
  return table([
    ["Кто", (b) => h("span", {}, b.display_name || "—", " ", shortId(b.user_id))],
    ["Причина", (b) => b.reason],
    ["С", (b) => dt(b.created_at)],
    ["До", (b) => (b.expires_at ? dt(b.expires_at) : "бессрочно")],
    ["Снят", (b) => (b.lifted_at ? dt(b.lifted_at) : "—")],
    ["Статус", (b) => pill(b.active ? "active" : "archived")],
  ], items, (b) => [
    btn("Профиль", () => openUser(b.user_id)),
    b.active && btn("Разбанить", async () => (await unbanUser(b.user_id)) && render(), "small ok"),
  ]);
});

view("Модерация", "bcontent", "Заявки бизнесов", async () => {
  const st = (state.bcontent ??= "pending");
  toolbar(filterSelect([["pending", "Ждут проверки"], ["approved", "Одобренные"], ["rejected", "Отклонённые"], ["withdrawn", "Отозванные"]], st, (v) => { state.bcontent = v; render(); }));
  const { items } = await api("GET", `/admin/business-content?status=${st}`);
  if (!items.length) return h("div", { class: "card empty" }, "Заявок нет");
  return h("div", { class: "cards" }, items.map((c) => {
    const imgBox = h("div");
    if (c.image_url) blobUrl(c.image_url.replace(API, "")).then((u) => imgBox.append(h("img", { class: "photo", src: u, alt: "Новое фото", style: "max-height:260px" }))).catch(() => imgBox.append(h("span", { class: "muted" }, "Фото недоступно")));
    return h("div", { class: "card" },
      h("div", { class: "row", style: "justify-content:space-between;align-items:center" },
        h("h3", {}, `${c.place} — ${c.kind === "photo" ? "новое фото" : "новое описание"}`), pill(c.status)),
      h("div", { class: "muted" }, "Отправлено " + dt(c.created_at)),
      h("div", { class: "grid2", style: "margin-top:10px" },
        h("div", {}, h("div", { class: "section-title" }, "Сейчас"),
          c.kind === "photo"
            ? (c.current_cover_image_url ? h("img", { class: "photo", src: c.current_cover_image_url, alt: "", style: "max-height:260px" }) : h("p", { class: "muted" }, "Фото нет"))
            : h("p", {}, c.current_description_en || "—")),
        h("div", {}, h("div", { class: "section-title" }, "Предлагают"),
          c.kind === "photo" ? imgBox : [h("p", {}, c.description_en || "—"), c.description_ar && h("p", { dir: "rtl" }, c.description_ar)])),
      c.reject_reason && h("p", { class: "error" }, "Причина отказа: " + c.reject_reason),
      st === "pending" && h("div", { class: "row", style: "margin-top:10px" },
        btn("Одобрить и опубликовать", async () => {
          await run(() => api("POST", `/admin/business-content/${c.id}/approve`), "Опубликовано");
          render();
        }, "small ok"),
        btn("Отклонить", async () => {
          const v = await ask("Отклонить заявку", [{ name: "reason", label: "Причина — её увидит бизнес, пишите по-английски", type: "textarea", required: true, validate: (x) => x.length < 3 && "Причина — от 3 символов" }], { submit: "Отклонить", danger: true });
          if (!v) return;
          await run(() => api("POST", `/admin/business-content/${c.id}/reject`, { reason: v.reason }), "Отклонено");
          render();
        }, "small bad")));
  }));
});

view("Модерация", "avatars", "Аватарки", async () => {
  const { items } = await api("GET", "/mod/avatars");
  if (!items.length) return h("div", { class: "card empty" }, "Новых аватарок нет");
  return h("div", { class: "cards" }, items.map((a) => {
    const box = h("div");
    blobUrl(a.image_url.replace(API, "")).then((u) => box.append(h("img", { class: "photo", src: u, alt: "Новая аватарка", style: "max-height:220px" })))
      .catch(() => box.append(h("span", { class: "muted" }, "Фото недоступно")));
    return h("div", { class: "card" },
      h("div", { class: "row", style: "justify-content:space-between;align-items:center" },
        h("h3", {}, a.display_name || "Без имени"), h("span", { class: "muted" }, dt(a.submitted_at))),
      h("div", { class: "grid2", style: "margin-top:10px" },
        h("div", {}, h("div", { class: "section-title" }, "Сейчас"),
          a.current_avatar_url ? h("img", { class: "photo", src: a.current_avatar_url, alt: "", style: "max-height:220px" }) : h("p", { class: "muted" }, "Нет")),
        h("div", {}, h("div", { class: "section-title" }, "Новая"), box)),
      h("div", { class: "row", style: "margin-top:10px" },
        btn("Одобрить", async () => {
          await run(() => api("POST", `/mod/avatars/${a.user_id}/approve`), "Одобрено");
          render();
        }, "small ok"),
        btn("Отклонить", async () => {
          const v = await ask("Отклонить аватарку", [{ name: "reason", label: "Причина — её увидит игрок, по-английски (необязательно)" }], { submit: "Отклонить", danger: true });
          if (!v) return;
          await run(() => api("POST", `/mod/avatars/${a.user_id}/reject`, { reason: v.reason || undefined }), "Отклонено");
          render();
        }, "small bad"),
        btn("Профиль", () => openUser(a.user_id))));
  }));
}, "avatars_pending");

view("Модерация", "comments", "Комментарии", async () => {
  const st = (state.comments ??= "visible");
  toolbar(filterSelect([["visible", "Видимые"], ["hidden", "Скрытые"], ["deleted", "Удалённые авторами"]], st, (v) => { state.comments = v; render(); }));
  const { items } = await api("GET", `/mod/comments?status=${st}`);
  return [
    h("p", { class: "muted" }, "Последние 300. Жалобы на комментарии — в разделе «Жалобы»."),
    table([
      ["Когда", (c) => dt(c.created_at)],
      ["Где", (c) => (c.target_type === "route" ? "Маршрут: " : "") + (c.target_title || "?")],
      ["Автор", (c) => c.author_name || shortId(c.author_id)],
      ["Текст", (c) => h("span", { style: "white-space:pre-wrap" }, c.body ?? "—")],
      ["Ответ", (c) => (c.parent_id ? "да" : "—")],
      ["Счёт", (c) => c.score],
      ["Статус", (c) => pill(c.status)],
    ], items, (c) => [
      c.status === "visible" && btn("Скрыть", async () => {
        const v = await ask("Скрыть комментарий", [{ name: "note", label: "Заметка (необязательно)" }], { submit: "Скрыть", danger: true, intro: "Автор получит уведомление." });
        if (!v) return;
        await run(() => api("POST", `/mod/comments/${c.id}/hide`, { note: v.note || undefined }), "Скрыт");
        render();
      }, "small bad"),
      c.status === "hidden" && btn("Вернуть", async () => {
        await run(() => api("POST", `/mod/comments/${c.id}/restore`), "Возвращён");
        render();
      }, "small ok"),
      c.author_id && btn("Автор", () => openUser(c.author_id)),
    ]),
  ];
});

// ═════════════ ОСТАЛЬНОЕ ═════════════
view("Остальное", "dashboard", "Дашборд", async () => {
  toolbar(btn("Обновить", render, ""));
  const d = await api("GET", "/admin/dashboard");
  const tile = (k, v, hot, go_) => h("div", { class: "tile" + (hot ? " hot" : ""), style: go_ ? "cursor:pointer" : "", onclick: go_ && (() => go(go_)) }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));
  return [
    h("div", { class: "section-title" }, "Очереди"),
    h("div", { class: "tiles" },
      tile("Чеки на проверке", d.queues.receipts_pending, d.queues.receipts_pending > 0, "receipts"),
      tile("Чекины на проверке", d.queues.checkins_pending, d.queues.checkins_pending > 0, "checkins"),
      tile("Объекты с жалобами", d.queues.reports_open_targets, d.queues.reports_open_targets > 0, "reports"),
      tile("Аватарки на проверке", d.queues.avatars_pending, d.queues.avatars_pending > 0, "avatars")),
    h("div", { class: "section-title" }, "Сегодня (по Дубаю, с " + dt(d.day_starts_at) + ")"),
    h("div", { class: "tiles" },
      tile("Новые пользователи", d.today.new_users),
      tile("Активные", d.today.active_users),
      tile("Чекины", d.today.checkins),
      tile("Комментарии", d.today.comments, false, "comments"),
      tile("Чеки приняты", d.today.receipts.verified),
      tile("Чеки на проверке", d.today.receipts.pending_review),
      tile("Чеки отклонены", d.today.receipts.rejected),
      tile("Вызовы ИИ по чекам", d.today.receipt_ai_calls),
      tile("Оценка затрат на ИИ", "$" + d.today.receipt_ai_cost_usd_estimate.toFixed(2))),
    h("div", { class: "section-title" }, "Всего"),
    h("div", { class: "tiles" }, tile("Пользователи", d.totals.users), tile("Действующие баны", d.totals.active_bans, false, "bans")),
  ];
});

// ───── пользователи ─────
view("Остальное", "users", "Пользователи", async () => {
  const q = (state.usersQ ??= "");
  const input = h("input", { placeholder: "Имя (от 2 букв) или точный id", value: q, style: "width:280px" });
  const search = () => { state.usersQ = input.value.trim(); render(); };
  input.addEventListener("keydown", (e) => e.key === "Enter" && search());
  toolbar(input, btn("Найти", search, "primary"));
  setTimeout(() => input.focus(), 0);
  if (q.length < 2) return h("div", { class: "card empty" }, "Введите имя или id пользователя. Email хранится в Supabase, по нему здесь не найти.");
  const { items } = await api("GET", `/admin/users?q=${encodeURIComponent(q)}`);
  return table([
    ["Имя", (u) => u.display_name],
    ["id", (u) => shortId(u.id)],
    ["XP", (u) => u.xp.toLocaleString("ru-RU")],
    ["Уровень", (u) => u.level],
    ["Страна", (u) => u.home_country],
    ["Роль", (u) => (u.role === "user" ? "—" : pill(u.role))],
    ["Бан", (u) => (u.banned ? pill("banned") : "—")],
    ["С нами с", (u) => dt(u.created_at)],
  ], items, (u) => btn("Открыть", () => openUser(u.id)));
});

async function openUser(id) {
  const u = await run(() => api("GET", `/admin/users/${id}`));
  const reload = () => openUser(id);
  const counts = (o) => Object.entries(o).map(([k, n]) => `${k}: ${n}`).join(", ") || "0";
  const isStaff = u.role !== "user";
  modal(u.display_name || "Пользователь",
    h("div", { class: "kv" },
      h("span", { class: "k" }, "id"), h("span", { class: "mono" }, u.id),
      h("span", { class: "k" }, "XP / уровень"), h("span", {}, `${u.xp.toLocaleString("ru-RU")} / ${u.level}`),
      h("span", { class: "k" }, "Роль"), h("span", {}, u.role),
      h("span", { class: "k" }, "Бан"), h("span", {}, u.banned ? pill("banned") : "нет"),
      h("span", { class: "k" }, "Страна / язык"), h("span", {}, `${u.home_country || "—"} / ${u.locale || "—"}`),
      h("span", { class: "k" }, "Согласие"), h("span", {}, u.consent_version ? `${u.consent_version}, ${dt(u.consented_at)}` : "нет"),
      h("span", { class: "k" }, "Чеки"), h("span", {}, counts(u.counts.receipts)),
      h("span", { class: "k" }, "Чекины"), h("span", {}, counts(u.counts.checkins)),
      h("span", { class: "k" }, "Маршруты"), h("span", {}, u.counts.routes),
      h("span", { class: "k" }, "С нами с"), h("span", {}, dt(u.created_at))),
    isStaff
      ? h("p", { class: "muted" }, "Это админ: банить, удалять и менять XP нельзя. Сначала снимите права на сервере (scripts.admin remove).")
      : h("div", { class: "row" },
        btn("± XP", async () => {
          const v = await ask("Изменить XP", [
            { name: "amount", label: "Сколько (+ или −)", type: "number", required: true, validate: (x) => (!Number(x) && "Не 0") },
            { name: "reason", label: "Причина (увидит пользователь)", required: true, validate: (x) => x.length < 3 && "От 3 символов" }]);
          if (v) { await run(() => api("POST", `/admin/users/${id}/xp`, { amount: Number(v.amount), reason: v.reason }), "XP изменён"); reload(); } else reload();
        }, ""),
        btn("Выдать награду", async () => {
          const rewards = (await api("GET", "/admin/rewards")).items.filter((r) => r.status === "active");
          const v = await ask("Выдать награду", [
            { name: "reward_id", label: "Награда", type: "select", options: rewards.map((r) => [r.id, `${r.title_en} (${r.kind}, выдано ${r.issued_count}${r.total_supply ? "/" + r.total_supply : ""})`]) },
            { name: "note", label: "Заметка (необязательно)" }]);
          if (v) { await run(() => api("POST", `/admin/users/${id}/rewards`, { reward_id: v.reward_id, note: v.note || undefined }), "Награда выдана"); }
          reload();
        }, ""),
        u.banned
          ? btn("Разбанить", async () => { await unbanUser(id); reload(); }, "ok")
          : btn("Забанить", async () => { await banUser(id, u.display_name); reload(); }, "bad"),
        btn("Удалить аккаунт", async () => {
          const v = await ask("Удалить аккаунт навсегда", [{ name: "confirm", label: "Это необратимо. Напишите УДАЛИТЬ", required: true, validate: (x) => x !== "УДАЛИТЬ" && "Напишите УДАЛИТЬ заглавными" }],
            { submit: "Удалить навсегда", danger: true, intro: "Только по запросу самого человека (закон ОАЭ о персональных данных)." });
          if (!v) return reload();
          await run(() => api("DELETE", `/admin/users/${id}`), "Аккаунт удалён");
          render();
        }, "bad")),
    h("div", { class: "section-title" }, "Баны"),
    table([["Причина", (b) => b.reason], ["С", (b) => dt(b.created_at)], ["До", (b) => (b.expires_at ? dt(b.expires_at) : "бессрочно")], ["Активен", (b) => yes(b.active)]], u.bans),
    h("div", { class: "section-title" }, "Награды"),
    table(Object.keys(u.rewards[0] || { title_en: 1 }).filter((k) => !k.endsWith("id")).slice(0, 5).map((k) => [k, (r) => (typeof r[k] === "string" && /^\d{4}-\d\d-\d\dT/.test(r[k]) ? dt(r[k]) : r[k])]), u.rewards),
    h("div", { class: "section-title" }, "Последние события XP"),
    table([["Когда", (e) => dt(e.created_at)], ["XP", (e) => e.amount], ["За что", (e) => e.reason]], u.xp_events),
  );
}

// ───── контент: общий CRUD ─────
function contentView(id, title, cfg) {
  view("Остальное", id, title, async () => {
    toolbar(btn("Создать", () => jsonEditor(`Новый объект: ${title.toLowerCase()}`, cfg.template(), async (obj) => {
      await api("POST", cfg.path, Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== "")));  // пустые строки — «не задано»
      toast("Создано");
      render();
    }, cfg.hint), "primary"));
    const { items } = await api("GET", cfg.path);
    return table(cfg.cols, items, (row) => [
      btn("Изменить", () => {
        const before = Object.fromEntries(cfg.editable.map((k) => [k, row[k] ?? null]));
        jsonEditor(`Изменить: ${cfg.name(row)}`, before, async (obj) => {
          const diff = Object.fromEntries(Object.entries(obj).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))
            .map(([k, v]) => [k, v === "" ? null : v]));  // стёртое поле — очистить
          if (!Object.keys(diff).length) return;
          await api("PATCH", `${cfg.path}/${row.id}`, diff);
          toast("Сохранено");
          render();
        }, "Меняются только поля, которые вы правили. Даты — с часовым поясом (…Z или +04:00).");
      }),
      cfg.extra?.(row),
    ]);
  });
}

function uploadButton(label, path) {
  return btn(label, async () => {
    const v = await ask(label, [{ name: "file", label: "JPEG, PNG или WebP", type: "file", accept: "image/jpeg,image/png,image/webp", required: true }], { submit: "Загрузить" });
    if (!v?.file) return;
    const fd = new FormData();
    fd.append("file", v.file);
    await run(() => api("POST", path, undefined, { form: fd }), "Загружено");
    render();
  });
}

const img = (url) => (url ? h("img", { class: "thumb", src: url, alt: "" }) : "—");

const PLACE_FIELDS_HINT = "map_icon: fort | tower | dune | oasis | beach | museum | mosque | camels | cafe | market | park. " +
  "xp_reward — своё XP за посещение (пусто — редкость + бонус за удалённость от Ливы). " +
  "required_xp > 0 — секретное место: пока у игрока меньше XP, точка показывается кругом, описание и фото скрыты (бизнес секретным быть не может). " +
  "access_status: open | seasonal | restricted | closed. opening_hours: {\"mon\": \"09:00-18:00\", \"fri\": \"closed\", \"sat\": \"24h\"} — по Дубаю. " +
  "facilities: parking, toilets, shade, mosque, fuel, food, water.";

async function openGallery(place) {
  const { items } = await run(() => api("GET", `/admin/places/${place.id}/photos`));
  const credit = h("input", { placeholder: "Автор и лицензия, напр. «Zamir, CC BY-SA 4.0»", style: "flex:1" });
  const file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp" });
  modal("Галерея: " + place.name_en,
    h("p", { class: "muted" }, "До 20 фото. Фото из интернета — только со свободной лицензией, автора указывайте обязательно."),
    table([
      ["", (ph) => img(ph.url)],
      ["Автор", (ph) => ph.credit],
      ["Порядок", (ph) => ph.position],
    ], items, (ph) => [
      btn("Изменить", async () => {
        const v = await ask("Фото галереи", [{ name: "credit", label: "Автор и лицензия", value: ph.credit ?? "" }, { name: "position", label: "Порядок (меньше — раньше)", type: "number", min: 0, value: ph.position }]);
        if (v) await run(() => api("PATCH", `/admin/place-photos/${ph.id}`, { credit: v.credit || null, position: Number(v.position) }), "Сохранено");
        openGallery(place);
      }),
      btn("Удалить", async () => {
        await run(() => api("DELETE", `/admin/place-photos/${ph.id}`), "Удалено");
        openGallery(place);
      }, "small bad"),
    ]),
    h("div", { class: "row" }, file, credit, btn("Добавить", async () => {
      if (!file.files[0]) return toast("Выберите файл", true);
      const fd = new FormData();
      fd.append("file", file.files[0]);
      const qs = credit.value.trim() ? "?credit=" + encodeURIComponent(credit.value.trim()) : "";
      await run(() => api("POST", `/admin/places/${place.id}/photos${qs}`, undefined, { form: fd }), "Добавлено");
      openGallery(place);
    }, "primary")));
}

contentView("places", "Места", {
  path: "/admin/places",
  name: (r) => r.name_en,
  cols: [["", (r) => img(r.cover_image_url)], ["Название", (r) => r.name_en], ["id", (r) => shortId(r.id)], ["slug", (r) => h("span", { class: "mono" }, r.slug)], ["Категория", (r) => r.category], ["Редкость", (r) => r.rarity], ["XP", (r) => (r.xp_reward ?? "по правилам")],
    ["Значок", (r) => r.map_icon], ["Секрет", (r) => (r.required_xp ? `от ${r.required_xp} XP` : "—")],
    ["Координаты", (r) => h("span", { class: "mono" }, `${r.lat}, ${r.lng}`)], ["QR", (r) => yes(r.has_qr_code)], ["Статус", (r) => pill(r.status)]],
  editable: ["name_en", "name_ar", "description_en", "description_ar", "category", "lat", "lng", "rarity", "size", "checkin_radius_m", "requires_4x4", "safety_note_en", "price_level", "hide_photos_until_visit", "status",
    "map_icon", "is_featured", "required_xp", "xp_reward", "access_status", "access_note_en", "visit_duration_min", "opening_hours", "how_to_get_en", "best_time_en", "facilities"],
  template: () => ({ slug: "new-place", name_en: "", description_en: "", category: "attraction", lat: 23.1, lng: 53.8, rarity: "common", size: "small", requires_4x4: false, status: "draft" }),
  hint: "Создаётся черновиком. Координаты — в ОАЭ (lat 22–27, lng 51–57). slug потом не меняется. Опубликовать: «Изменить» → status: published.\n" + PLACE_FIELDS_HINT,
  extra: (r) => [uploadButton("Обложка", `/admin/places/${r.id}/image?kind=cover`), uploadButton("Штамп", `/admin/places/${r.id}/image?kind=stamp`),
    btn("Галерея", () => openGallery(r)),
    btn("QR", async () => {
      const ok = await ask("Новый QR-код", [], { submit: "Создать код", intro: r.has_qr_code ? "Старая табличка перестанет работать." : "Код покажется один раз — сразу напечатайте табличку." });
      if (!ok) return;
      const res = await run(() => api("POST", `/admin/places/${r.id}/qr-code`));
      modal("QR-код: " + r.name_en, h("div", { class: "tile" }, h("div", { class: "k" }, "Код (показывается один раз)"), h("div", { class: "v mono" }, res.qr_code)), h("p", { class: "muted" }, res.note));
      render();
    })],
});

contentView("routes", "Маршруты", {
  path: "/admin/routes",
  name: (r) => r.title_en,
  cols: [["Название", (r) => r.title_en], ["Сложность", (r) => r.difficulty], ["4×4", (r) => yes(r.requires_4x4)], ["Остановок", (r) => r.stops.length],
    ["Длительность", (r) => (r.estimated_duration_min ? Math.round(r.estimated_duration_min / 6) / 10 + " ч" : "—")], ["Км", (r) => r.distance_km ?? "авто"], ["Статус", (r) => pill(r.status)]],
  editable: ["title_en", "title_ar", "description_en", "difficulty", "requires_4x4", "estimated_duration_min", "distance_km", "stops", "stop_notes", "status"],
  template: () => ({ title_en: "", description_en: "", difficulty: "easy", requires_4x4: false, estimated_duration_min: 120, distance_km: null, stops: ["<id места>", "<id места>"], stop_notes: {}, status: "draft" }),
  hint: "Официальный маршрут. stops — id мест по порядку (2–30): в разделе «Места» нажмите на id, он скопируется. " +
    "stop_notes — заметки к остановкам: {\"<id места>\": \"Fuel up here\"} (по-английски, до 500 символов). " +
    "distance_km — длина по дорогам; null — приложение посчитает по прямым и пометит как примерную.",
  extra: (r) => r.is_official && uploadButton("Обложка", `/admin/routes/${r.id}/image`),
});

const reqText = (reqs) => reqs.map((q) => q.kind === "min_xp" ? `XP ≥ ${q.xp}` : `${q.kind} × ${q.count}${q.rarity ? " " + q.rarity : ""}${q.category ? " " + q.category : ""}`).join("; ");
contentView("challenges", "Челленджи", {
  path: "/admin/challenges",
  name: (r) => r.title_en,
  cols: [["", (r) => img(r.stamp_image_url)], ["Код", (r) => h("span", { class: "mono" }, r.code)], ["Название", (r) => r.title_en], ["Условия", (r) => reqText(r.requirements)], ["XP", (r) => r.xp_reward],
    ["Период", (r) => (r.starts_at || r.ends_at ? `${dt(r.starts_at)} – ${dt(r.ends_at)}` : "всегда")], ["Включён", (r) => pill(r.is_active ? "active" : "draft")]],
  editable: ["title_en", "title_ar", "description_en", "requirements", "xp_reward", "starts_at", "ends_at", "is_active"],
  template: () => ({ code: "new-challenge", title_en: "", description_en: "", requirements: [{ kind: "visit_places", count: 3, rarity: "rare" }], xp_reward: 1000, starts_at: null, ends_at: null, is_active: false }),
  hint: "Условия: visit_places {count, rarity?, category?, place_ids?}, purchase_distinct_businesses {count, category?}, return_purchases {count}, min_xp {xp}. Создаётся выключенным.",
  extra: (r) => uploadButton("Штамп", `/admin/challenges/${r.id}/image`),
});

contentView("rewards", "Награды", {
  path: "/admin/rewards",
  name: (r) => r.title_en,
  cols: [["", (r) => img(r.image_url)], ["Код", (r) => h("span", { class: "mono" }, r.code)], ["Название", (r) => r.title_en], ["Тип", (r) => r.kind], ["Мин. XP", (r) => r.min_xp],
    ["Выдано", (r) => `${r.issued_count}${r.total_supply ? " / " + r.total_supply : ""}`], ["Статус", (r) => pill(r.status)]],
  editable: ["title_en", "title_ar", "description_en", "rarity", "unlock_challenge_id", "min_xp", "total_supply", "claimable_from", "claimable_until", "redeemable_from", "redeemable_until", "status"],
  template: () => ({ code: "new-reward", kind: "digital", title_en: "", description_en: "", rarity: "common", business_id: null, unlock_challenge_id: null, min_xp: 0, total_supply: null, is_numbered: false, status: "draft" }),
  hint: "kind: sticker | coupon | digital. Купону нужен business_id. kind, business_id и is_numbered потом не меняются.",
  extra: (r) => uploadButton("Картинка", `/admin/rewards/${r.id}/image`),
});

contentView("businesses", "Бизнесы", {
  path: "/admin/businesses",
  name: (r) => r.place_name,
  cols: [["Место", (r) => r.place_name], ["TRN", (r) => h("span", { class: "mono" }, r.trn || "—")], ["Названия на чеке", (r) => r.receipt_names.join(", ")], ["Телефон", (r) => r.phone],
    ["Скидки", (r) => r.discount_tiers.map((t) => `${t.percent}% от ${t.min_xp} XP`).join(", ") || "—"], ["Сотрудники", (r) => r.members.length], ["Статус", (r) => pill(r.status)]],
  editable: ["trn", "receipt_names", "phone", "whatsapp", "opening_hours", "is_pickup_point", "allow_gps_checkin", "xp_per_aed", "status"],
  template: () => ({ place_id: "<id места: «Места» → нажать на id>", trn: null, receipt_names: [], phone: null, whatsapp: null, is_pickup_point: false, allow_gps_checkin: false, xp_per_aed: null, status: "active" }),
  hint: "Сначала создайте место, потом бизнес с его place_id. receipt_names — как продавец написан на чеке.",
  extra: (r) => [
    btn("Скидки", () => jsonEditor("Скидки по уровню: " + r.place_name, r.discount_tiers.map(({ min_xp, percent, title_en }) => ({ min_xp, percent, title_en })), async (tiers) => {
      await api("PUT", `/admin/businesses/${r.id}/discount-tiers`, { tiers });
      toast("Скидки сохранены");
      render();
    }, "До 5 уровней: min_xp — с какого XP, percent — 1–50. Заменяет весь список.")),
    btn("Сотрудники", () => openMembers(r)),
  ],
});

function openMembers(b) {
  const input = h("input", { placeholder: "id пользователя", style: "flex:1" });
  modal("Доступ к бизнес-кабинету: " + b.place_name,
    h("p", { class: "muted" }, "Человек должен хотя бы раз войти в приложение. id — в его профиле или в разделе «Пользователи»."),
    table([["Имя", (m) => m.display_name], ["id", (m) => h("span", { class: "mono" }, m.user_id)], ["Роль", (m) => m.role]], b.members,
      (m) => btn("Убрать", async () => {
        const nb = await run(() => api("DELETE", `/admin/businesses/${b.id}/members/${m.user_id}`), "Доступ снят");
        openMembers(nb);
        render();
      }, "small bad")),
    h("div", { class: "row" }, input, btn("Добавить", async () => {
      const nb = await run(() => api("PUT", `/admin/businesses/${b.id}/members/${input.value.trim()}`), "Доступ выдан");
      openMembers(nb);
      render();
    }, "primary")));
}

contentView("seasons", "Сезоны", {
  path: "/admin/seasons",
  name: (r) => r.name_en,
  cols: [["Код", (r) => h("span", { class: "mono" }, r.code)], ["Название", (r) => r.name_en], ["Начало", (r) => dt(r.starts_at)], ["Фестиваль", (r) => `${dt(r.festival_starts_at)} – ${dt(r.festival_ends_at)}`], ["Конец", (r) => dt(r.ends_at)]],
  editable: ["name_en", "starts_at", "festival_starts_at", "festival_ends_at", "ends_at"],
  template: () => ({ code: "2027-28", name_en: "Liwa Winter Season 2027/28", starts_at: "2027-10-01T00:00:00+04:00", festival_starts_at: "2027-12-15T00:00:00+04:00", festival_ends_at: "2028-01-04T00:00:00+04:00", ends_at: "2028-05-01T00:00:00+04:00" }),
  hint: "starts_at ≤ festival_starts_at < festival_ends_at < ends_at. Сезоны не пересекаются.",
});

contentView("announcements", "Объявления", {
  path: "/admin/announcements",
  name: (r) => r.title_en,
  cols: [["Заголовок", (r) => r.title_en], ["Текст", (r) => r.body_en], ["Ссылка", (r) => r.link_url], ["С", (r) => dt(r.starts_at)], ["По", (r) => (r.ends_at ? dt(r.ends_at) : "без конца")]],
  editable: ["title_en", "title_ar", "body_en", "body_ar", "link_url", "starts_at", "ends_at"],
  template: () => ({ title_en: "", body_en: "", link_url: null, starts_at: new Date().toISOString(), ends_at: null }),
  hint: "Баннер в приложении на время starts_at – ends_at. Ссылка — только https://.",
  extra: (r) => btn("Удалить", async () => {
    if (!(await ask("Удалить объявление?", [], { submit: "Удалить", danger: true, intro: r.title_en }))) return;
    await run(() => api("DELETE", `/admin/announcements/${r.id}`), "Удалено");
    render();
  }, "small bad"),
});

// ───── служебное ─────
view("Остальное", "audit", "Журнал действий", async () => {
  const f = (state.audit ??= { action: "", target_type: "", target_id: "", actor_id: "" });
  const inputs = Object.fromEntries(Object.keys(f).map((k) => [k, h("input", { placeholder: k, value: f[k], style: "width:150px" })]));
  const apply = () => { for (const k in inputs) f[k] = inputs[k].value.trim(); render(); };
  for (const i of Object.values(inputs)) i.addEventListener("keydown", (e) => e.key === "Enter" && apply());
  toolbar(...Object.values(inputs), btn("Фильтр", apply, "primary"));
  const rows = [];
  const box = h("div", { class: "cards" });
  const more = btn("Ещё", () => load(rows.at(-1)?.created_at), "");
  async function load(before) {
    const qs = new URLSearchParams(Object.entries({ ...f, before: before || "", limit: "100" }).filter(([, v]) => v));
    const { items } = await run(() => api("GET", "/admin/audit?" + qs));
    rows.push(...items);
    more.hidden = items.length < 100;
    box.replaceChildren(table([
      ["Когда", (a) => dt(a.created_at)], ["Кто", (a) => a.actor_name || shortId(a.actor_id)], ["Действие", (a) => h("span", { class: "mono" }, a.action)],
      ["Объект", (a) => h("span", {}, a.target_type || "", " ", shortId(a.target_id))], ["IP", (a) => a.ip],
      ["Подробности", (a) => (Object.keys(a.data || {}).length ? h("span", { class: "mono" }, JSON.stringify(a.data)) : "—")],
    ], rows), more);
  }
  await load();
  return box;
});

view("Остальное", "staff", "Админы", async () => {
  const { items } = await api("GET", "/admin/staff");
  return [
    h("p", { class: "muted" }, "Назначить или снять админа можно только командой на сервере: uv run python -m scripts.admin add|remove <user_id>"),
    table([["Имя", (s) => s.name], ["id", (s) => h("span", { class: "mono" }, s.user_id)], ["Роль", (s) => s.role], ["Telegram", (s) => s.telegram_id], ["С", (s) => dt(s.since)]], items),
  ];
});

view("Остальное", "rules", "Правила", async () => {
  const r = await api("GET", "/admin/rules");
  return [
    h("p", { class: "muted" }, "Только просмотр. Меняются в файле rules.toml на сервере."),
    h("div", { class: "cards" }, Object.entries(r).map(([sec, val]) => h("div", { class: "card" }, h("h3", {}, sec),
      val && typeof val === "object" && !Array.isArray(val)
        ? h("div", { class: "kv" }, Object.entries(val).map(([k, v]) => [h("span", { class: "k" }, k), h("span", { class: "mono" }, typeof v === "object" ? JSON.stringify(v) : String(v))]))
        : h("span", { class: "mono" }, JSON.stringify(val))))),
  ];
});

// ───────────── вход ─────────────
async function login() {
  const err = $("login-error");
  err.hidden = true;
  try {
    await api("GET", "/admin/dashboard");
  } catch (e) {
    sessionStorage.removeItem("liwago_admin_token");
    err.textContent = e.code === "ADMIN_MFA_REQUIRED" ? "Нужен второй фактор: войдите с кодом из приложения-аутентификатора и вставьте новый токен."
      : e.status === 404 || e.status === 401 ? "Нет доступа." : errText(e);
    err.hidden = false;
    $("login").hidden = false;
    $("app").hidden = true;
    return;
  }
  sessionStorage.setItem("liwago_admin_token", TOKEN);
  $("login").hidden = true;
  $("app").hidden = false;
  try {
    const me = await api("GET", "/me");
    $("whoami").textContent = me.display_name || me.id;
  } catch { /* не важно */ }
  buildNav();
  go(location.hash.slice(1) || "dashboard");
}

function logout() {
  TOKEN = "";
  sessionStorage.removeItem("liwago_admin_token");
  closeModal();
  $("app").hidden = true;
  $("login").hidden = false;
  $("token").value = "";
}

$("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  TOKEN = $("token").value.trim();
  login();
});
$("logout").addEventListener("click", logout);
window.addEventListener("hashchange", () => current && location.hash.slice(1) !== current.id && go(location.hash.slice(1)));

if (TOKEN) login();
else $("login").hidden = false;
