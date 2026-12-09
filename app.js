(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- DATA ---------- */
  let items = (window.KITNAHAI_RAW_ITEMS || []).map((r, i) => ({
    id: i + 1, name: r[0], cat: r[1], rate: null, aliases: r[2].toLowerCase(), isCustom: false
  }));
  const WEIGHTS = new Array(50, 100, 150, 200, 250, 350, 500, 750, 1000, 1250, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 20000, 25000);
const AMOUNTS = new Array(5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 750, 1000, 1500, 2000, 2500);

  const CATS = ["Veg", "Fruits", "Provisions", "Eggs & Meat", "Custom"];

  let currentLang = "en-IN", role = "customer", mode = "voice", view = "pick";
  let list = []; // { uid, itemId, type: 'w'|'a', value }
  let staged = { itemId: null, type: null, value: null };
  let searchQuery = "";
  let priceAnswer = null, uploaded = false;
  let billShown = false, ops = [];
  let customPhrases = {};
  let rec = null, snapTimers = [];

  /* ---------- i18n ---------- */
  const T = key => {
    const p = window.KITNAHAI_I18N, x = window.KITNAHAI_UI_EXTRA;
    return (p && p.ui && p.ui[currentLang] && p.ui[currentLang][key]) ||
           (x && x[currentLang] && x[currentLang][key]) ||
           (x && x["en-IN"] && x["en-IN"][key]) ||
           (p && p.ui && p.ui["en-IN"] && p.ui["en-IN"][key]) || "";
  };
  const tr = (key, fb) => T(key) || fb;

  function itemName(it) {
    if (!it) return "";
    if (it.isCustom) return it.name;
    const p = window.KITNAHAI_I18N, x = window.KITNAHAI_ITEMS_EXTRA;
    return (p && p.items && p.items[currentLang] && p.items[currentLang][it.id]) ||
           (x && x[currentLang] && x[currentLang][it.id]) || it.name;
  }

  function catLabel(c) {
    if (c === "Veg") return tr("catVeg", "Veg");
    if (c === "Fruits") return tr("catFruits", "Fruits");
    if (c === "Provisions") return tr("catProv", "Provisions");
    if (c === "Eggs & Meat") return tr("catMeat", "Eggs & Meat");
    return "Custom";
  }
  const itemById = id => items.find(i => i.id === id);

  function say(msg, ok) {
    const s = $("status");
    if (!s) return;
    s.textContent = msg;
    s.className = ok ? "ok" : "";
  }

  /* ---------- SPEECH SYNTHESIS (TAP-TO-SPEAK) ---------- */
  function speak(text) {
    if (!text || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = currentLang;
    setTimeout(() => { try { window.speechSynthesis.speak(u); } catch (_) {} }, 50);
  }

  function chime() {
    try {
      const c = new (window.AudioContext || window.webkitAudioContext)();
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = 880; g.gain.value = 0.06;
      o.connect(g); g.connect(c.destination);
      o.start(); o.stop(c.currentTime + 0.08);
    } catch (_) {}
  }

  /* ---------- FORMAT / PARSE ---------- */
  function fmtW(g) {
    if (g >= 1000) {
      const kg = g / 1000;
      return (Number.isInteger(kg) ? kg : kg.toFixed(2).replace(/\.?0+$/, "")) + " kg";
    }
    return Math.round(g) + " g";
  }
  const money = n => "Rs " + n.toFixed(2);

  const NUM_MAP = [
    [/\b(ten|das|padi|పది|दस)\b/g, " 10 "], [/\b(fifteen|pandrah|padihenu|పదిహేను|पंद्रह)\b/g, " 15 "],
    [/\b(twenty|bees|iravai|ఇరవై|बीस)\b/g, " 20 "], [/\b(twenty five|pachis|iravai aidu|ఇరవై ఐదు|पच्चीस)\b/g, " 25 "],
    [/\b(thirty|tees|mupphai|ముప్పై|तीस)\b/g, " 30 "], [/\b(forty|chalis|nalabhai|నలభై|चालीस)\b/g, " 40 "],
    [/\b(fifty|pachas|pachaas|yaabhai|యాభై|पचास)\b/g, " 50 "], [/\b(sixty|saath|aravai|అరవై|साठ)\b/g, " 60 "],
    [/\b(seventy|sattar|debbhai|డెబ్బై|सत्तर)\b/g, " 70 "], [/\b(eighty|assi|enabhai|ఎనభై|अस्सी)\b/g, " 80 "],
    [/\b(ninety|nabbe|tombhai|తొంభై|नब्बे)\b/g, " 90 "], [/\b(hundred|sau|vanda|వంద|सौ)\b/g, " 100 "],
    [/\b(two hundred|do sau|rendu vandalu|రెండు వందలు|दो सौ)\b/g, " 200 "],
    [/\b(five hundred|paanch sau|aidu vandalu|ఐదు వందలు|पांच सौ)\b/g, " 500 "],
    [/\b(one|ek|oka|okati|ఒక|ఒకటి|एक)\b/g, " 1 "], [/\b(two|do|rendu|రెండు|दो)\b/g, " 2 "],
    [/\b(three|teen|moodu|మూడు|तीन)\b/g, " 3 "], [/\b(four|char|nalugu|నాలుగు|चार)\b/g, " 4 "],
    [/\b(five|paanch|aidu|ఐదు|पांच)\b/g, " 5 "]
  ];

  function normNum(text) {
    let o = " " + text.toLowerCase() + " ";
    o = o.replace(/[\u0C66-\u0C6F]/g, c => String(c.charCodeAt(0) - 0x0C66))
         .replace(/[\u0966-\u096F]/g, c => String(c.charCodeAt(0) - 0x0966));
    for (const [rx, rep] of NUM_MAP) o = o.replace(rx, rep);
    return o.replace(/\s+/g, " ").trim();
  }

  const FRACS = [
    [/(?:muppaavu|muppavu|paune|three quarter|ముప్పావు|पौने)/, 750],
    [/(?:paavu|pao|quarter|పావు|पाव)/, 250],
    [/(?:aadha|ara kilo|ara|half|అర కిలో|అర|आधा)/, 500],
    [/(?:sawa|సవా|सवा)/, 1250],
    [/(?:dedh|ఒకటిన్నర|डेढ़)/, 1500],
    [/(?:dhai|రెండున్నర|ढाई)/, 2500]
  ];
  const KG_RX = /(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilos|kilogram|kilograms|కిలో|किलो)/;
  const G_RX = /(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams|గ్రాములు|గ్రా|ग्राम)(?![a-z])/;
  const okW = g => g >= 50 && g <= 25000;

  function parseWeight(raw) {
    const s = normNum(String(raw));
    if (!s) return null;
    for (const [rx, g] of FRACS) if (rx.test(s)) return g;
    let m = s.match(KG_RX); if (m) { const g = Math.round(parseFloat(m[1]) * 1000); if (okW(g)) return g; }
    m = s.match(G_RX); if (m) { const g = Math.round(parseFloat(m[1])); if (okW(g)) return g; }
    if (/^\d+(?:\.\d+)?$/.test(s)) { const n = parseFloat(s); const g = n <= 25 ? Math.round(n * 1000) : Math.round(n); if (okW(g)) return g; }
    return null;
  }

  function stripWeight(seg) {
    for (const [rx, g] of FRACS) {
      const r = new RegExp(rx.source, "g");
      if (r.test(seg)) return { grams: g, rest: seg.replace(new RegExp(rx.source, "g"), " ").replace(/\s+/g, " ").trim() };
    }
    for (const rx of [KG_RX, G_RX]) {
      const m = seg.match(rx);
      if (m) {
        const g = Math.round(parseFloat(m[1]) * (rx === KG_RX ? 1000 : 1));
        if (okW(g)) return { grams: g, rest: seg.replace(rx, " ").replace(/\s+/g, " ").trim() };
      }
    }
    return { grams: null, rest: seg };
  }

  const RS = "(?:₹|rs\\.?|rupees?|rupaye|రూపాయలు|రూపాయి|रुपये|रुपए)";
  const AMT_RX = new RegExp(`${RS}\\s*(\\d+)|(\\d+)\\s*(?:${RS}|worth|ki|ka|కి|కు)|(?:for|worth)\\s*(\\d+)`);
  function parseAmountLoose(raw) {
    const s = normNum(String(raw));
    const m = s.match(AMT_RX);
    const n = m ? parseInt(m[1] || m[2] || m[3], 10) : (/^\d+(?:\.\d+)?$/.test(s) ? parseFloat(s) : null);
    return n && n >= 5 && n <= 2500 ? n : null;
  }

  /* ---------- ITEM MATCHING (VOICE & OCR) ---------- */
  function matchTokens() {
    const out = [];
    for (const it of items) {
      const first = it.name.toLowerCase().split("(")[0].trim();
      const loc = itemName(it).toLowerCase().split("(")[0].trim();
      const al = it.aliases.split(" ").filter(t => t.length >= 3);
      for (const term of new Set([first, loc, ...al])) if (term.length >= 2) out.push({ term, item: it });
    }
    return out.sort((a, b) => b.term.length - a.term.length);
  }

  function findItemIn(text) {
    for (const { term, item } of matchTokens()) {
      const rx = new RegExp("(?:^|\\s)" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s|$)");
      if (rx.test(text)) return { item, term };
    }
    return null;
  }

  /* ---------- VOICE RECOGNITION ---------- */
  const SPEECH_FALLBACK = { "or-IN": "hi-IN", "as-IN": "bn-IN", "doi-IN": "hi-IN" };
  function stopListen() {
    if (rec) { try { rec.abort(); } catch (_) {} rec = null; }
    document.querySelectorAll(".mic.rec").forEach(b => b.classList.remove("rec"));
  }

  function listen(btn, cb) {
    if (btn.classList.contains("rec")) { stopListen(); say("Stopped."); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { say("Mic voice unavailable in this browser. Use Chrome or switch to Manual."); return; }
    if (location.protocol !== "https:" && !["localhost", "127.0.0.1", ""].includes(location.hostname)) {
      say("Mic requires HTTPS. Open https://kitnahua.online"); return;
    }
    stopListen();
    const r = new SR();
    rec = r;
    r.lang = SPEECH_FALLBACK[currentLang] || currentLang;
    r.interimResults = false; r.continuous = false; r.maxAlternatives = 3;
    btn.classList.add("rec");
    say("Listening... speak now.");
    r.onresult = e => {
      const res = e.results[0]; let best = res[0].transcript;
      for (let a = 0; a < res.length; a++) if (/\d/.test(normNum(res[a].transcript))) { best = res[a].transcript; break; }
      cb(best);
    };
    r.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") say("Mic blocked. Allow microphone in browser settings.");
      else if (e.error === "no-speech") say("Didn't hear anything. Tap Mic and try again.");
      else if (e.error !== "aborted") say("Mic notice (" + e.error + ").");
    };
    r.onend = () => { btn.classList.remove("rec"); if (rec === r) rec = null; };
    try { r.start(); } catch (e) { btn.classList.remove("rec"); say("Could not start mic: " + e.message); }
  }
  /* ---------- STEP 1: PICK & TAP-TO-SPEAK AUTOMATION ---------- */
  function renderDropdown() {
    const dd = $("itemDropdown"), q = searchQuery.toLowerCase().trim();
    const f = items.filter(it => !q || it.name.toLowerCase().includes(q) || itemName(it).toLowerCase().includes(q) || it.aliases.includes(q));
    dd.innerHTML = "";
    const ph = document.createElement("option");
    ph.value = "";
    ph.textContent = `-- ${tr("x_select", "Select item")} (${f.length}) --`;
    dd.appendChild(ph);

    CATS.forEach(c => {
      const g = f.filter(it => (it.isCustom ? "Custom" : it.cat) === c);
      if (!g.length) return;
      const og = document.createElement("optgroup");
      og.label = `${catLabel(c)} (${g.length})`;
      g.forEach(it => {
        const o = document.createElement("option");
        o.value = it.id;
        o.textContent = itemName(it) + (it.rate ? ` (Rs ${it.rate}/kg)` : "");
        og.appendChild(o);
      });
      dd.appendChild(og);
    });
    dd.value = staged.itemId && f.some(i => i.id === staged.itemId) ? staged.itemId : "";
  }

  function renderPills() {
    const wp = $("weightPills");
    if (wp) {
      wp.innerHTML = "";
      WEIGHTS.forEach(w => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pill" + (staged.type === "w" && staged.value === w ? " selected" : "");
        b.textContent = fmtW(w);
        b.onclick = () => {
          $("wInput").value = "";
          setQty("w", w);
          speakWeightAndPrice();
        };
        wp.appendChild(b);
      });
    }

    const ap = $("amountPills");
    if (ap) {
      ap.innerHTML = "";
      AMOUNTS.forEach(a => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pill" + (staged.type === "a" && staged.value === a ? " selected" : "");
        b.textContent = "Rs " + a;
        b.onclick = () => {
          $("aInput").value = "";
          setQty("a", a);
          speakDenomAndWeight();
        };
        ap.appendChild(b);
      });
    }
  }

  function fillQtySelects() {
    $("wSelect").innerHTML = `<option value="">--</option>` + WEIGHTS.map(w => `<option value="${w}">${fmtW(w)}</option>`).join("");
    $("aSelect").innerHTML = `<option value="">--</option>` + AMOUNTS.map(a => `<option value="${a}">Rs ${a}</option>`).join("");
    renderPills();
  }

  function selectItem(id, shouldSpeak = true) {
    staged.itemId = id;
    $("itemDropdown").value = id || "";
    updateHint();
    const it = itemById(id);
    if (it && shouldSpeak) speak(itemName(it));
  }

  function setQty(type, value) {
    staged.type = type;
    staged.value = value;
    $("wSelect").value = type === "w" && WEIGHTS.includes(value) ? value : "";
    $("aSelect").value = type === "a" && AMOUNTS.includes(value) ? value : "";
    if (type === "w") $("aInput").value = ""; else $("wInput").value = "";
    renderPills();
    updateHint();
  }

  function calc(itemId, type, value) {
    const it = itemById(itemId), rate = it && it.rate;
    if (type === "w") return { grams: value, amount: rate ? (value / 1000) * rate : null };
    return { grams: rate ? (value / rate) * 1000 : null, amount: value };
  }

  function updateHint() {
    const el = $("qtyHint"), it = itemById(staged.itemId);
    if (!it) { el.textContent = tr("x_select", "Select item"); return; }
    let s = itemName(it);
    if (staged.type) {
      const c = calc(it.id, staged.type, staged.value);
      s += staged.type === "w" ? ` - ${fmtW(staged.value)}` : ` - Rs ${staged.value}`;
      if (staged.type === "w" && c.amount != null) s += ` = ${money(c.amount)}`;
      if (staged.type === "a" && c.grams != null) s += ` = ${fmtW(c.grams)}`;
    }
    el.textContent = s;
  }

  /* Automatic voice output on user's behalf */
  function speakWeightAndPrice() {
    const it = itemById(staged.itemId);
    const w = staged.type === "w" ? staged.value : parseWeight($("wInput").value);
    if (!w) { speak("Select a weight first"); return; }
    const name = it ? itemName(it) + " " : "";
    const c = it ? calc(it.id, "w", w) : { amount: null };
    const phrase = c.amount != null
      ? `${name}${fmtW(w)}, ${Math.round(c.amount)} rupees`
      : `${name}${fmtW(w)}`;
    speak(phrase);
  }

  function speakDenomAndWeight() {
    const it = itemById(staged.itemId);
    const a = staged.type === "a" ? staged.value : parseFloat($("aInput").value);
    if (!a || a < 5) { speak("Select an amount first"); return; }
    const name = it ? itemName(it) + " " : "";
    const c = it ? calc(it.id, "a", a) : { grams: null };
    const phrase = c.grams != null
      ? `${name}${a} rupees, ${fmtW(c.grams)}`
      : `${name}${a} rupees`;
    speak(phrase);
  }

  function addStaged() {
    const it = itemById(staged.itemId);
    if (!it) { say("Select an item first."); return; }
    if (!staged.type) { say("Choose a weight (50g-25kg) or an amount (Rs 5-Rs 2500)."); return; }
    list.push({ uid: Date.now() + Math.random(), itemId: it.id, type: staged.type, value: staged.value });
    chime();
    const label = `${itemName(it)} ${staged.type === "w" ? fmtW(staged.value) : "Rs " + staged.value}`;
    say(`Added: ${label}`, true);
    speak(label);
    staged.type = null; staged.value = null;
    $("wSelect").value = ""; $("aSelect").value = ""; $("wInput").value = ""; $("aInput").value = "";
    billShown = false; ops = [];
    renderPills(); updateHint(); renderChips();
  }

  function removeStaged() {
    const it = itemById(staged.itemId);
    if (!it) { say("Select an item first."); return; }
    const before = list.length;
    list = list.filter(r => r.itemId !== it.id);
    say(before === list.length ? `${itemName(it)} is not in the list.` : `${itemName(it)} removed.`);
    billShown = false; ops = [];
    renderChips();
  }

  function deleteFromCatalog() {
    const it = itemById(staged.itemId);
    if (!it) { say("Select an item in the dropdown to remove from catalog."); return; }
    const removedName = itemName(it);
    items = items.filter(i => i.id !== it.id);
    list = list.filter(r => r.itemId !== it.id);
    staged.itemId = null;
    renderDropdown(); renderChips(); updateHint();
    say(`Removed "${removedName}" from item catalog.`);
  }

  function qtyLabel(r) { return r.type === "w" ? fmtW(r.value) : "Rs " + r.value; }

  function renderChips() {
    const box = $("chips");
    box.innerHTML = "";
    list.forEach(r => {
      const c = document.createElement("span");
      c.className = "chip";
      c.innerHTML = `${esc(itemName(itemById(r.itemId)))} - ${esc(qtyLabel(r))} <button type="button" aria-label="remove">x</button>`;
      c.querySelector("button").onclick = () => {
        list = list.filter(x => x.uid !== r.uid);
        billShown = false; ops = [];
        renderChips();
        if (view === "list") renderListView();
      };
      box.appendChild(c);
    });
    $("chipCount").textContent = list.length;
    $("dockInfo").textContent = `${list.length} ${tr("dockItems", "ITEMS")}`;
  }

  function addCustomItem(name) {
    const n = name.trim();
    if (!n) { say("Enter an item name."); return; }
    let it = items.find(i => i.name.toLowerCase() === n.toLowerCase() || itemName(i).toLowerCase() === n.toLowerCase());
    if (!it) {
      it = { id: Date.now() % 1e9 + Math.floor(Math.random() * 1000) + 1000, name: n, cat: "Custom", rate: null, aliases: n.toLowerCase(), isCustom: true };
      items.push(it);
    }
    searchQuery = ""; $("searchInput").value = "";
    renderDropdown(); selectItem(it.id, true);
    $("ownName").value = "";
    say(`"${n}" added. Now choose a quantity.`, true);
  }

  function onItemSpeech(raw) {
    const norm = normNum(raw);
    const hit = findItemIn(norm.replace(/[,;]+/g, " "));
    if (!hit) { say(`Item not recognised: "${raw}". Pick it from the dropdown or add your own item.`); return; }
    selectItem(hit.item.id, true);
    const rest = norm.replace(hit.term, " ").replace(/\s+/g, " ");
    const { grams } = stripWeight(rest);
    if (grams) { setQty("w", grams); if (mode === "voice") addStaged(); return; }
    const amt = parseAmountLoose(rest);
    if (amt && AMT_RX.test(rest)) { setQty("a", amt); if (mode === "voice") addStaged(); return; }
    say(`Heard ${itemName(hit.item)} - now choose or speak weight or Rs amount.`, true);
  }

  /* ---------- STEP 2: LIST VIEW & AUTOMATED ITEM PHRASES ---------- */
  function rowAmount(r) { return calc(r.itemId, r.type, r.value); }

  function renderAutoItemPhrases() {
    const box = $("itemPhraseButtons");
    if (!box) return;
    box.innerHTML = "";
    if (!list.length) {
      box.innerHTML = `<small style="color:var(--muted);">Add items to get automatic speaking phrases.</small>`;
      return;
    }
    list.forEach(r => {
      const it = itemById(r.itemId);
      if (!it) return;
      const c = rowAmount(r);
      const qStr = r.type === "w" ? fmtW(r.value) : `${r.value} rupees`;
      const extra = (priceAnswer === "yes" && it.rate)
        ? (r.type === "w" ? `, ${Math.round(c.amount)} rupees` : `, ${fmtW(c.grams)}`)
        : "";
      const speakPhrase = `${itemName(it)}, ${qStr}${extra}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-speak";
      btn.style.fontSize = "0.75rem";
      btn.textContent = `Speak: "${speakPhrase}"`;
      btn.onclick = () => speak(speakPhrase);
      box.appendChild(btn);
    });
  }

  function renderListView() {
    const box = $("listRows");
    box.innerHTML = "";
    if (!list.length) box.innerHTML = `<small style="color:var(--muted)">${esc(tr("x_empty", "No items yet."))}</small>`;
    list.forEach(r => {
      const it = itemById(r.itemId), c = rowAmount(r);
      let sub = "";
      if (priceAnswer === "yes" && it.rate) {
        sub = r.type === "w" ? `${money(c.amount)} (Rs ${it.rate}/kg)` : `= ${fmtW(c.grams)} (Rs ${it.rate}/kg)`;
      }
      const div = document.createElement("div");
      div.className = "lrow";
      div.innerHTML = `<div><strong>${esc(itemName(it))}</strong> - ${esc(qtyLabel(r))}<small>${esc(sub)}</small></div><div class="row"></div>`;
      const right = div.lastChild;
      if (priceAnswer === "yes") {
        const inp = document.createElement("input");
        inp.type = "number";
        inp.className = "rate";
        inp.placeholder = "Rs/kg";
        inp.inputMode = "decimal";
        if (it.rate) inp.value = it.rate;
        inp.onchange = () => {
          const v = parseFloat(inp.value);
          it.rate = (v >= 1 && v <= 5000) ? v : null;
          renderListView();
          renderDropdown();
          updateHint();
        };
        right.appendChild(inp);
      }
      const x = document.createElement("button");
      x.type = "button";
      x.className = "x";
      x.textContent = "x";
      x.onclick = () => {
        list = list.filter(z => z.uid !== r.uid);
        billShown = false;
        ops = [];
        renderChips();
        renderListView();
        updateBill();
      };
      right.appendChild(x);
      box.appendChild(div);
    });

    renderAutoItemPhrases();
    $("priceYes").hidden = priceAnswer !== "yes";
    $("priceNo").hidden = priceAnswer !== "no";
    $("btnPriceYes").className = "btn" + (priceAnswer === "yes" ? " btn-primary" : " ghost");
    $("btnPriceNo").className = "btn" + (priceAnswer === "no" ? " btn-primary" : " ghost");
    $("shareBox").hidden = !(list.length && (priceAnswer === "no" || billShown));
    renderPhrases();
  }

  function goView(v) {
    view = v;
    $("viewPick").hidden = v !== "pick";
    $("viewList").hidden = v !== "list";
    $("btnDockMain").textContent = v === "pick" ? tr("x_go", "Go to list ->") : tr("x_back", "<- Add more items");
    stopListen();
    if (v === "list") {
      renderListView();
      say(list.length ? "Review your list. Do you have a price list?" : "Your list is empty - add items first.");
    } else {
      say("Pick an item, choose a quantity, tap + Add.");
    }
    window.scrollTo(0, 0);
  }

  /* ---------- LOCAL STALL PHRASES ---------- */
  const STALL = {
    "en-IN": ["How much per kg?", "How much total?", "Give fresh & weigh properly"],
    "hi-IN": ["किलो कितने का है?", "कुल कितना हुआ?", "ताज़ा देना और सही तौलना"],
    "te-IN": ["కిలో ఎంత?", "మొత్తం ఎంత అయ్యింది?", "తాజావి వేయండి, సరిగ్గా తూచండి"],
    "ta-IN": ["கிலோ எவ்வளவு?", "மொத்தம் எவ்வளவு ஆச்சு?", "புதிதாக பார்த்து சரியாக எடை போடுங்கள்"],
    "kn-IN": ["ಕೆಜಿಗೆ ಎಷ್ಟು?", "ಒಟ್ಟು ಎಷ್ಟಾಯಿತು?", "ತಾಜಾ ಕೊಡಿ, ಸರಿಯಾಗಿ ತೂಕ ಮಾಡಿ"],
    "ml-IN": ["കിലോയ്ക്ക് എത്രയാണ്?", "ആകെ എത്രയായി?", "നല്ലത് നോക്കി കൃത്യമായി തൂക്കി തരൂ"],
    "mr-IN": ["किलो कसा दिला?", "एकूण किती झाले?", "ताजे द्या आणि बरोबर वजन करा"],
    "gu-IN": ["કિલોનો શું ભાવ છે?", "કુલ કેટલા થયા?", "તાજું આપજો અને બરાબર તોલજો"],
    "pa-IN": ["ਕਿਲੋ ਕਿਵੇਂ ਦਿੱਤੀ?", "ਕੁੱਲ ਕਿੰਨਾ ਹੋਇਆ?", "ਤਾਜ਼ਾ ਦੇਣਾ ਤੇ ਪੂਰਾ ਤੋਲਣਾ"],
    "or-IN": ["କିଲୋ କେତେ?", "ମୋଟ କେତେ ହେଲା?", "ତାଜା ଦେବେ ଓ ଠିକ୍ ଓଜନ କରିବେ"],
    "bn-IN": ["কিলো কত করে?", "মোট কত হলো?", "টাটকা দেবেন আর ঠিকমতো ওজন করবেন"],
    "as-IN": ["কিলো কিমানকৈ?", "মুঠ কিমান হ'ল?", "সতেজ দিব আৰু ঠিককৈ জুখিব"],
    "ur-IN": ["کلو کتنے کا ہے؟", "کل کتنا ہوا؟", "تازہ دینا اور صحیح تولنا"],
    "doi-IN": ["किलो किन्ना ऐ?", "कुल किन्ना होआ?", "ताजा देओ ते ठीक तोलो"]
  };

  function renderPhrases() {
    const box = $("phraseList");
    if (!box) return;
    box.innerHTML = "";
    const base = STALL[currentLang] || STALL["en-IN"];
    const mine = customPhrases[currentLang] || [];
    [...base.map(p => [p, false]), ...mine.map(p => [p, true])].forEach(([p, custom]) => {
      const row = document.createElement("div");
      row.className = "prow";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "phrase";
      b.textContent = `"${p}"`;
      b.onclick = () => speak(p);
      row.appendChild(b);
      if (custom) {
        const x = document.createElement("button");
        x.type = "button";
        x.className = "x";
        x.textContent = "x";
        x.onclick = () => {
          customPhrases[currentLang] = mine.filter(m => m !== p);
          renderPhrases();
        };
        row.appendChild(x);
      }
      box.appendChild(row);
    });
  }

  function addPhrase(text) {
    const p = (text || "").trim();
    if (!p) {
      say("Type or speak a phrase first.");
      return;
    }
    if (!customPhrases[currentLang]) customPhrases[currentLang] = [];
    customPhrases[currentLang].push(p.slice(0, 120));
    $("phraseInput").value = "";
    renderPhrases();
    say("Phrase added.", true);
  }

  /* ---------- CLOSE-UP PRICE BOARD SNAPS & OCR ---------- */
  function parseRates(text) {
    const tokens = matchTokens();
    let hits = 0;
    text.split(/\r?\n/).forEach(line => {
      const l = " " + line.toLowerCase()
        .replace(/[₹,;:|=\-–]/g, " ")
        .replace(/\/\s*kg|per\s*kg|\brs\.?/g, " ")
        .replace(/\s+/g, " ") + " ";
      const nums = l.match(/\d{1,4}(?:\.\d+)?/g);
      if (!nums) return;
      const rate = parseFloat(nums[nums.length - 1]);
      if (!(rate >= 1 && rate <= 5000)) return;
      for (const { term, item } of tokens) {
        if (term.length < 3) continue;
        if (l.includes(" " + term + " ") || l.includes(" " + term)) {
          item.rate = rate;
          hits++;
          break;
        }
      }
    });
    return hits;
  }

  function clearSnaps() {
    snapTimers.forEach(t => clearTimeout(t));
    snapTimers = [];
    if ($("snapGallery")) $("snapGallery").innerHTML = "";
    if ($("boardSnapInput")) $("boardSnapInput").value = "";
  }

  async function handleMultiUpload(fileList) {
    if (!fileList || !fileList.length) return;
    uploaded = true;
    billShown = false;
    let totalHits = 0;
    const files = Array.from(fileList);

    for (const file of files) {
      if (file.type.startsWith("image/")) {
        const img = document.createElement("img");
        const objUrl = URL.createObjectURL(file);
        img.src = objUrl;
        img.alt = "Close-up price board snap";
        let zoom = 0;
        img.onclick = () => {
          zoom = (zoom + 1) % 3;
          img.style.transform = ["scale(1)", "scale(2.2)", "scale(3.2)"][zoom];
          img.style.transformOrigin = "top left";
        };
        $("snapGallery").appendChild(img);
        const timer = setTimeout(() => {
          URL.revokeObjectURL(objUrl);
          img.remove();
        }, 60000);
        snapTimers.push(timer);

        say(`Reading close-up photo (${file.name}) via OCR...`);
        try {
          const Tess = await window.loadOCR();
          const r = await Tess.recognize(file, "eng", {
            langPath: "https://" + "cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int"

          });
          totalHits += parseRates(r.data.text || "");
        } catch (_) {
          say("Photo uploaded, but OCR failed (offline?). Enter Rs/kg beside each item.");
        }
      } else {
        const txt = await file.text();
        totalHits += parseRates(txt);
      }
    }

    say(
      totalHits
        ? `OCR matched ${totalHits} price(s) from your close-up snaps. Tap Kitna Hua to compute.`
        : "Snaps uploaded. No text prices auto-matched - type Rs/kg beside each item.",
      totalHits > 0
    );
    renderListView();
    renderDropdown();
    updateHint();
  }

  /* ---------- BILL & CALCULATOR ---------- */
  function baseTotal() {
    return list.reduce((s, r) => s + (rowAmount(r).amount || 0), 0);
  }

  function grand() {
    let t = baseTotal();
    for (const o of ops) {
      if (o.op === "+") t += o.n;
      else if (o.op === "-") t -= o.n;
      else if (o.op === "*") t *= o.n;
      else if (o.op === "/" && o.n !== 0) t /= o.n;
    }
    return Math.max(0, t);
  }

  function computeBill() {
    if (!list.length) {
      say("Your list is empty - add items first.");
      return;
    }
    if (priceAnswer === null) {
      say("Please answer: Do you have a price list? (Yes / No)");
      return;
    }
    if (priceAnswer === "no") {
      billShown = false;
      say("No price list: save your list in .txt form or send it on WhatsApp.");
      renderListView();
      updateBill();
      return;
    }
    if (!uploaded && !items.some(i => i.rate)) {
      say("Upload close-up snaps of the price board or enter Rs/kg beside each item.");
      return;
    }
    const missing = list.filter(r => rowAmount(r).amount == null).map(r => itemName(itemById(r.itemId)));
    if (missing.length) {
      say("Rate missing for: " + [...new Set(missing)].join(", ") + ". Enter Rs/kg beside each item.");
      renderListView();
      return;
    }
    billShown = true;
    ops = [];
    renderListView();
    updateBill();
    if (mode === "voice") speakBill();
    else say("Bill ready: " + money(grand()), true);
  }

  function updateBill() {
    $("billBox").hidden = !billShown;
    if (!billShown) return;
    $("billLabel").textContent = `${tr(role === "vendor" ? "modeVend" : "modeCust", role === "vendor" ? "Vendor Quick Bill" : "Customer Check")} - Total`;
    $("billAmt").textContent = money(grand());
    $("billBase").textContent = `${list.length} ITEMS = ${money(baseTotal())}`;
    $("opSteps").textContent = ops.map(o => `${o.op}${o.n}`).join("  ");
  }

  const TOTAL_SAY = {
    "en-IN": (n, t) => `Total ${n} items. Your final bill is ${t} rupees.`,
    "hi-IN": (n, t) => `कुल ${n} सामान। आपका बिल ${t} रुपये हुआ।`,
    "te-IN": (n, t) => `మొత్తం ${n} వస్తువులు. మీ బిల్లు ${t} రూపాయలు అయ్యింది.`,
    "ta-IN": (n, t) => `மொத்தம் ${n} பொருட்கள். உங்கள் பில் ${t} ரூபாய் ஆயிற்று.`,
    "kn-IN": (n, t) => `ಒಟ್ಟು ${n} ವಸ್ತುಗಳು. ನಿಮ್ಮ ಬಿಲ್ ${t} ರೂಪಾಯಿ ಆಯಿತು.`,
    "ml-IN": (n, t) => `ആകെ ${n} സാധനങ്ങൾ. നിങ്ങളുടെ ബിൽ ${t} രൂപയായി.`,
    "mr-IN": (n, t) => `एकूण ${n} वस्तू. तुमचे बिल ${t} रुपये झाले.`,
    "gu-IN": (n, t) => `કુલ ${n} વસ્તુઓ. તમારું બિલ ${t} રૂપિયા થયું.`,
    "pa-IN": (n, t) => `ਕੁੱਲ ${n} ਚੀਜ਼ਾਂ। ਤੁਹਾਡਾ ਬਿੱਲ ${t} ਰੁਪਏ ਹੋਇਆ।`,
    "or-IN": (n, t) => `ମୋଟ ${n} ସାମଗ୍ରୀ। ଆପଣଙ୍କ ବିଲ୍ ${t} ଟଙ୍କା ହେଲା।`,
    "bn-IN": (n, t) => `মোট ${n} টি জিনিস। আপনার বিল ${t} টাকা হয়েছে।`,
    "as-IN": (n, t) => `মুঠ ${n} টা বস্তু। আপোনাৰ বিল ${t} টকা হৈছে।`,
    "ur-IN": (n, t) => `کل ${n} اشیاء۔ آپ کا بل ${t} روپے ہوا۔`,
    "doi-IN": (n, t) => `कुल ${n} चीजां। तुंदा बिल ${t} रपे होआ।`
  };

  function speakBill() {
    const s = (TOTAL_SAY[currentLang] || TOTAL_SAY["en-IN"])(list.length, Math.round(grand()));
    say(`Bill: ${money(grand())} - ${s}`, true);
    speak(s);
  }

  function buildText() {
    const lines = ["kitnahua.online - Shopping list", ""];
    list.forEach((r, i) => {
      const it = itemById(r.itemId), c = rowAmount(r);
      let s = `${i + 1}. ${itemName(it)} - ${qtyLabel(r)}`;
      if (billShown && c.amount != null) {
        s += r.type === "w" ? ` @ Rs ${it.rate}/kg = ${money(c.amount)}` : (c.grams != null ? ` (= ${fmtW(c.grams)})` : "");
      }
      lines.push(s);
    });
    if (billShown) {
      lines.push("", `Total: ${money(grand())}`);
    }
    lines.push("", "(Calculated via kitnahua.online)");
    return lines.join("\n");
  }

  function copyText(s) {
    try {
      navigator.clipboard.writeText(s);
    } catch (_) {
      const t = document.createElement("textarea");
      t.value = s;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
  }

  /* ---------- DISCLAIMERS & LANGUAGE ---------- */
  function renderDisclaimers() {
    const d = window.KITNAHAI_DISCLAIMERS;
    const disc = (d && (d[currentLang] || d["en-IN"])) || {
      title: "Legal Disclaimers & Regulatory Boundaries (Tap to Expand)",
      badge: "v 9 Notices",
      list: []
    };
    $("disclaimerTitle").textContent = disc.title;
    $("disclaimerBadge").textContent = disc.badge;
    const box = $("disclaimerList");
    box.innerHTML = "";
    disc.list.forEach(t => {
      const p = document.createElement("div");
      p.style.cssText = "padding:5px 7px;background:#f8fafc;border-radius:8px;border:1px solid var(--border)";
      p.textContent = t;
      box.appendChild(p);
    });
  }

  function applyLang() {
    document.querySelectorAll("[data-i18n]").forEach(el => {
      const v = T(el.dataset.i18n);
      if (v) el.textContent = v;
    });
    $("btnDockMain").textContent = view === "pick" ? tr("x_go", "Go to list ->") : tr("x_back", "<- Add more items");
    renderDisclaimers();
    renderDropdown();
    renderPhrases();
    updateHint();
    renderChips();
    if (view === "list") {
      renderListView();
      updateBill();
    }
  }

  /* ---------- EVENT LISTENERS ---------- */
  $("langSelect").onchange = () => {
    currentLang = $("langSelect").value;
    stopListen();
    applyLang();
  };

  $("roleToggle").querySelectorAll("button").forEach(b => b.onclick = () => {
    $("roleToggle").querySelectorAll("button").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
    role = b.dataset.role;
    updateBill();
  });

  $("inputModeToggle").querySelectorAll("button").forEach(b => b.onclick = () => {
    $("inputModeToggle").querySelectorAll("button").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
    mode = b.dataset.mode;
    document.body.dataset.mode = mode;
    stopListen();
  });

  $("searchInput").oninput = () => {
    searchQuery = $("searchInput").value;
    renderDropdown();
  };

  $("itemDropdown").onchange = () => {
    const v = parseInt($("itemDropdown").value, 10);
    selectItem(v || null, true);
  };

  $("btnSpeakSelectedItem").onclick = () => {
    const it = itemById(staged.itemId);
    if (it) speak(itemName(it));
    else say("Select an item first.");
  };

  $("btnDelCatalogItem").onclick = deleteFromCatalog;

  $("wSelect").onchange = () => {
    if ($("wSelect").value) {
      $("wInput").value = "";
      setQty("w", parseInt($("wSelect").value, 10));
      speakWeightAndPrice();
    }
  };

  $("aSelect").onchange = () => {
    if ($("aSelect").value) {
      $("aInput").value = "";
      setQty("a", parseInt($("aSelect").value, 10));
      speakDenomAndWeight();
    }
  };

  $("wInput").onchange = () => {
    const g = parseWeight($("wInput").value);
    if (g) {
      setQty("w", g);
      speakWeightAndPrice();
    } else if ($("wInput").value) {
      say("Enter a weight between 50g and 25kg.");
    }
  };

  $("aInput").onchange = () => {
    const v = parseFloat($("aInput").value);
    if (v >= 5 && v <= 2500) {
      setQty("a", v);
      speakDenomAndWeight();
    } else if ($("aInput").value) {
      say("Enter an amount between Rs 5 and Rs 2500.");
    }
  };

  $("btnSpeakWeightPrice").onclick = speakWeightAndPrice;
  $("btnSpeakDenomWeight").onclick = speakDenomAndWeight;

  $("btnItemMic").onclick = () => listen($("btnItemMic"), onItemSpeech);
  $("btnWMic").onclick = () => listen($("btnWMic"), t => {
    const g = parseWeight(t);
    if (g) {
      setQty("w", g);
      speakWeightAndPrice();
      if (staged.itemId && mode === "voice") addStaged();
    } else {
      say(`Weight not understood: "${t}". Say 50g to 25kg.`);
    }
  });

  $("btnAMic").onclick = () => listen($("btnAMic"), t => {
    const a = parseAmountLoose(t);
    if (a) {
      setQty("a", a);
      speakDenomAndWeight();
      if (staged.itemId && mode === "voice") addStaged();
    } else {
      say(`Amount not understood: "${t}". Say Rs 5 to Rs 2500.`);
    }
  });

  $("btnPlus").onclick = addStaged;
  $("btnMinus").onclick = removeStaged;
  $("btnOwnAdd").onclick = () => addCustomItem($("ownName").value);
  $("btnOwnMic").onclick = () => listen($("btnOwnMic"), t => {
    $("ownName").value = t.trim();
    addCustomItem(t);
  });

  $("btnDockMain").onclick = () => goView(view === "pick" ? "list" : "pick");
  $("btnPhraseAdd").onclick = () => addPhrase($("phraseInput").value);
  $("btnPhraseMic").onclick = () => listen($("btnPhraseMic"), t => addPhrase(t));

  $("btnPriceYes").onclick = () => {
    priceAnswer = "yes";
    billShown = false;
    renderListView();
    updateBill();
  };

  $("btnPriceNo").onclick = () => {
    priceAnswer = "no";
    billShown = false;
    renderListView();
    updateBill();
  };

  $("boardSnapInput").onchange = e => handleMultiUpload(e.target.files);
  $("btnClearSnaps").onclick = clearSnaps;
  $("btnCompute").onclick = computeBill;

  $("btnOp").onclick = () => {
    const n = parseFloat($("opVal").value);
    if (isNaN(n)) return;
    if ($("opSel").value === "/" && n === 0) {
      say("Cannot divide by zero.");
      return;
    }
    ops.push({ op: $("opSel").value, n });
    $("opVal").value = "";
    updateBill();
  };

  $("btnUndoOp").onclick = () => {
    ops.pop();
    updateBill();
  };

  $("btnSpeakBill").onclick = speakBill;
  $("btnCopyBill").onclick = () => {
    copyText(grand().toFixed(2));
    say(`Copied Rs ${grand().toFixed(2)} to clipboard.`, true);
  };

  $("btnSave").onclick = () => {
    const url = URL.createObjectURL(new Blob([buildText()], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "kitnahua-list.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    say("List saved as kitnahua-list.txt", true);
  };

  $("btnWa").onclick = () => window.open("https://" + "wa.me/?text=" + encodeURIComponent(buildText()), "_blank", "noopener");

   $("btnQr").onclick = () => {
    const img = $("qrImg");
    if (img && !img.src) {
      img.src = "https://" + "https://qrserver.com" + encodeURIComponent("https://kitnahua.online");
    }
    $("qrModal").style.display = "flex";
  };

  $("btnCloseQr").onclick = () => { $("qrModal").style.display = "none"; };
  $("qrModal").onclick = e => { if (e.target === $("qrModal")) $("qrModal").style.display = "none"; };

  $("btnShare").onclick = async () => {
    const d = { title: "kitnahua.online", text: "Instant voice market & kirana calculator!", url: "https://kitnahua.online" };
    if (navigator.share) {
      try { await navigator.share(d); } catch (_) {}
    } else {
      copyText(d.url);
      alert("Link copied: " + d.url);
    }
  };

  $("btnReset").onclick = () => {
    stopListen();
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    items = (window.KITNAHAI_RAW_ITEMS || []).map((r, i) => ({
      id: i + 1, name: r[0], cat: r[1], rate: null, aliases: r[2].toLowerCase(), isCustom: false
    }));
    list = [];
    staged = { itemId: null, type: null, value: null };
    searchQuery = "";
    priceAnswer = null;
    uploaded = false;
    billShown = false;
    ops = [];
    customPhrases = {};
    clearSnaps();
    ["searchInput", "wInput", "aInput", "ownName", "phraseInput", "opVal"].forEach(id => {
      if ($(id)) $(id).value = "";
    });
    $("wSelect").value = "";
    $("aSelect").value = "";
    renderPills();
    renderDropdown();
    updateHint();
    renderChips();
    goView("pick");
    say("All session data wiped (DPDP Act 2023 Zero-Data Compliance).", true);
  };

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

  try {
    fillQtySelects();
    applyLang();
    goView("pick");
  } catch (e) {
    say("Init error: " + e.message);
  }
})();
