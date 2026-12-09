/* Small progress chip for a published calculator page: shows a build running now, or one that just finished.
   Inlined by lib/render.ts. Shares its dismissed-run list with the sidebar card (lib/build-progress.ts). */
(function () {
  var cfg = __CHIP_CONFIG__;
  var KEY = "finexis-dismissed-runs";
  var root = document.getElementById("build-chip-root");
  if (!root) return;

  function get(k) { try { return localStorage.getItem(k); } catch { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }
  function dismissed() { try { var v = JSON.parse(get(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
  function dismiss(id) { var d = dismissed(); if (d.indexOf(id) < 0) { d.push(id); put(KEY, JSON.stringify(d.slice(-50))); } }
  function mins(from) { var s = Math.max(0, Math.floor((Date.now() - Date.parse(from)) / 1000)); return s < 60 ? s + "s" : Math.floor(s / 60) + " min " + ("0" + (s % 60)).slice(-2) + "s"; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }

  var runs = [];
  var live = {};

  function render() {
    root.textContent = "";
    var d = dismissed();
    var finished = runs.filter(function (r) { return (r.state === "done" || r.state === "failed") && d.indexOf(r.id) < 0; })[0];
    var working = runs.filter(function (r) { return r.state === "running" || r.state === "queued"; })
      .sort(function (a, b) { return (b.state === "running") - (a.state === "running") || Date.parse(a.startedAt) - Date.parse(b.startedAt); });
    var cur = working[0];
    if (!finished && !cur) return;
    var chip = el("div", "bc-chip");
    // A build still running matters more than one that already finished, so it takes the chip.
    if (finished && !cur) {
      var ok = finished.state === "done";
      chip.classList.add(ok ? "bc-ok" : "bc-bad");
      chip.appendChild(el("strong", "", ok ? "✓ Build complete" : "Build failed"));
      chip.appendChild(el("span", "bc-t", finished.title));
      var x = el("button", "bc-x", "✕"); x.setAttribute("aria-label", "Dismiss");
      x.onclick = function () { dismiss(finished.id); render(); };
      chip.appendChild(x);
      if (ok && finished.slug) {
        var a = el("a", "bc-open", live[finished.slug] ? "Open calculator" : "Going live in about a minute");
        if (live[finished.slug]) { a.href = "/c/" + finished.slug; a.onclick = function () { dismiss(finished.id); }; }
        chip.appendChild(a);
      } else if (!ok) {
        var v = el("a", "bc-open", "View run"); v.href = finished.url; v.target = "_blank"; v.rel = "noreferrer"; chip.appendChild(v);
      }
    } else {
      var pct = Math.max(6, Math.round(cur.progress * 100));
      chip.appendChild(el("strong", "", (cur.state === "queued" ? "Waiting: " : "Building: ") + cur.title));
      var bar = el("div", "bc-bar"); var fill = el("i"); fill.style.width = pct + "%"; bar.appendChild(fill); chip.appendChild(bar);
      chip.appendChild(el("span", "bc-t", cur.step + " · " + mins(cur.startedAt) + (working.length > 1 ? " · +" + (working.length - 1) + " queued" : "")));
      var h = el("a", "bc-open", "Open the site"); h.href = "/"; chip.appendChild(h);
    }
    root.appendChild(chip);
  }

  function load() {
    fetch("/api/builds", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (data) {
      runs = data.runs || [];
      var d = dismissed();
      // Having this calculator open counts as having opened it.
      runs.forEach(function (r) { if (r.state === "done" && r.slug === cfg.slug) dismiss(r.id); });
      var pending = runs.filter(function (r) { return r.state === "done" && r.slug && d.indexOf(r.id) < 0; });
      return Promise.all(pending.map(function (r) {
        return fetch("/c/" + r.slug, { method: "HEAD", cache: "no-store" }).then(function (x) { live[r.slug] = x.ok; }, function () {});
      }));
    }).then(function () {
      render();
      var busy = runs.some(function (r) { return r.state === "running" || r.state === "queued"; });
      setTimeout(load, busy ? 5000 : 15000);
    }, function () { setTimeout(load, 15000); });
  }
  load();
  setInterval(render, 1000);
})();
