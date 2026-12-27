// Runs in the page. Keep all geometry in CSS pixels and report all broken regions
// together, so a narrow viewport doesn't need a separate run for each defect.
export function inspectTable({ state, seats, cards, actions, disabled = [], width, height, drawer = false }) {
  const errors = [];
  const all = (selector) => [...document.querySelectorAll(selector)];
  const visible = (el) => el?.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  const rect = (el) => el.getBoundingClientRect();
  const label = (button) => (button.getAttribute("aria-label") || button.textContent).replace(/\s/g, "");
  const check = (ok, message) => { if (!ok) errors.push(message); };
  const describe = (r) => [r.left, r.top, r.right, r.bottom].map(n => n.toFixed(1)).join(",");
  const inside = (r, box) => r.left >= box.left && r.top >= box.top && r.right <= box.right && r.bottom <= box.bottom;
  const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const regions = [];

  function inView(el, name) {
    if (!visible(el)) {
      errors.push(`${name} missing or hidden`);
      return false;
    }
    const r = rect(el);
    check(inside(r, viewport), `${name} outside viewport [${describe(r)}]`);
    // overflow:hidden can clip a child even when its DOMRect fits the viewport.
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const box = rect(parent);
      if ((style.overflowX !== "visible" && (r.left < box.left || r.right > box.right))
        || (style.overflowY !== "visible" && (r.top < box.top || r.bottom > box.bottom))) {
        errors.push(`${name} clipped by ${parent.className || parent.tagName} [${describe(box)}]`);
        break;
      }
    }
    return true;
  }

  function region(el, name, parts = []) {
    if (!inView(el, name)) return;
    // Raised cards and positioned seat details can extend beyond the layout box.
    const box = rect(el).toJSON();
    for (const part of parts) {
      if (!part) continue;
      const r = rect(part);
      box.left = Math.min(box.left, r.left);
      box.top = Math.min(box.top, r.top);
      box.right = Math.max(box.right, r.right);
      box.bottom = Math.max(box.bottom, r.bottom);
    }
    regions.push({ name, box });
  }

  function buttonCheck(button) {
    const name = label(button);
    if (!inView(button, name)) return;
    const r = rect(button);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    check(button.contains(hit), `${name} center covered by ${hit?.className || hit?.tagName || "nothing"}`);
    const blocked = disabled.includes(name);
    check(!!button.closest(':disabled, [inert], [aria-disabled="true"]') === blocked,
      `${name} should be ${blocked ? "disabled" : "clickable"}`);
  }

  check(innerWidth === width && innerHeight === height, `wrong viewport ${innerWidth}×${innerHeight}`);
  const scroll = document.documentElement.scrollWidth;
  check(scroll <= innerWidth + 1, `horizontal overflow ${scroll} > ${innerWidth} + 1`);
  const spectator = state === "spectator";
  const settled = state === "settled";
  const phase = settled ? ".result-modal" : spectator ? ".spectator-bar" : ".action-bar";
  const controls = all(`${phase} button`);
  for (const action of actions) {
    check(controls.some(b => label(b) === action), `${phase} missing ${action}`);
  }
  if (drawer) {
    const panel = document.querySelector(".counter-drawer");
    region(panel, "counter");
    const cells = all(".counter-cell");
    check(cells.length === 15, `expected 15 counter ranks, got ${cells.length}`);
    cells.forEach((el, i) => inView(el, `rank ${i + 1}`));
    all(".counter-drawer button").forEach(buttonCheck);
    region(document.querySelector(phase), phase);
    controls.forEach(buttonCheck);
  } else if (settled) {
    // Only the dialog is actionable while the modal backdrop is up.
    const dialog = document.querySelector('.result-modal[role="dialog"]');
    if (inView(dialog, "result dialog")) {
      check(dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1,
        "result dialog requires scrolling");
      check(all(".result-table tbody tr").length === 3, "incomplete result table");
      inView(document.querySelector(".result-table"), "result table");
      controls.forEach(buttonCheck);
    }
  } else {
    check(!visible(document.querySelector(".result-modal")), "unexpected settlement");
    region(document.querySelector(".hud"), "HUD");
    const hud = all(".hud button").map(label);
    for (const key of ["返回", "房间号", "音乐", "记牌器"]) {
      check(hud.some(name => name.includes(key)), `HUD missing ${key}`);
    }
    inView(document.querySelector(".hud__room-code"), "room code");
    inView(all(".hud__stats .hud-pill").find(el => el.textContent.includes("×")), "multiplier");
    const opponents = all(".seat");
    check(opponents.length === seats, `expected ${seats} opponents, got ${opponents.length}`);
    opponents.forEach((seat, i) => {
      const name = `seat ${i + 1}`;
      const parts = [".seat__avatar-wrap", ".seat__name", ".seat__meta span"].map(selector => {
        const part = seat.querySelector(selector);
        inView(part, `${name} ${selector}`);
        return part;
      });
      region(seat, name, parts);
    });
    inView(document.querySelector(".bottom-cards"), "bottom cards");
    region(document.querySelector(".bottom-cards__label"), "bottom label");
    const bottom = all(".bottom-cards .playing-card");
    check(bottom.length === 3, `expected three bottom thumbnails, got ${bottom.length}`);
    bottom.forEach((el, i) => region(el, `bottom ${i + 1}`));
    // The slot bounds enclose the actual played cards and combination label.
    const slots = all(".play-area__slot");
    check(slots.length === Number(spectator || state.startsWith("playing")), "wrong played-card state");
    slots.forEach((slot, i) => {
      const played = slot.querySelectorAll(".playing-card");
      check(played.length > 0, "missing played cards");
      played.forEach((el, index) => inView(el, `played card ${index + 1}`));
      const caption = slot.querySelector(".play-area__label");
      inView(caption, "combination label");
      region(slot, `play ${i + 1}`, [...played, caption]);
    });
    region(document.querySelector(".table-status"), "status");
    region(document.querySelector(phase), phase);
    if (spectator) {
      check(!all(".action-bar, .hand").some(visible), "spectator has player controls");
    } else {
      const me = document.querySelector(".me-panel");
      if (visible(me)) region(me, "me");
    }
    region(document.querySelector(".table-chat-toggle"), "chat");
    all(".table-screen button").forEach(buttonCheck);

    const hand = all(".hand__row .playing-card");
    check(hand.length === cards, `expected ${cards} hand cards, got ${hand.length}`);
    if (cards) region(document.querySelector(".hand"), "hand", hand);
    hand.forEach((card, i) => {
      const name = `card ${i + 1}`;
      if (!inView(card, name)) return;
      const r = rect(card);
      const next = card.nextElementSibling;
      // A full-width DOMRect alone misses stacked and completely covered cards.
      // Verify the exposed leading strip in this row, including its paint order.
      const step = (next ? Math.min(rect(next).left, r.right) : r.right) - r.left;
      check(step >= 10, `${name} exposed width ${step.toFixed(2)}px`);
      for (let x = 0.5; x < 10; x++) {
        if (!card.contains(document.elementFromPoint(r.left + x, r.top + r.height / 2))) {
          errors.push(`${name} covered within its first 10px at ${x}px`);
          break;
        }
      }
    });
  }

  for (let i = 0; i < regions.length; i++) {
    const { name, box: a } = regions[i];
    for (const { name: other, box: b } of regions.slice(i + 1)) {
      const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      check(dx <= 0 || dy <= 0, `${name} overlaps ${other} (${dx.toFixed(1)}×${dy.toFixed(1)}px)`);
    }
  }
  return errors;
}
