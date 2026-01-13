(() => {
  "use strict";

  // ==========================
  // Config
  // ==========================
  const PAGE_MARKER = "<<PAGE>>";
  const BLANK_MARKER = "<<空行>>";
  const THEME_KEY = "hitachino_theme";

  // ==========================
  // Helpers
  // ==========================
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const normalizeLines = (text) =>
    text.replace(/\r\n?/g, "\n").split("\n").map((s) => s.replace(/\s+$/g, ""));

  // だいたい文単位で割る（1段落が長すぎる対策）
  const splitBySentence = (text) => {
    const arr = text.match(/[^。！？]+[。！？]?/g);
    return arr && arr.length ? arr : [text];
  };

  // ==========================
  // Ruby / Bouten converter
  // ==========================
  const convertInlineMarks = (text) => {
    // 1) 《《強調》》 => 傍点
    text = text.replace(/《《(.*?)》》/g, '<em class="bouten">$1</em>');

    // 2) |漢字《ルビ》 (青空)
    text = text.replace(
      /[|｜]([^《]+)《([^》]+)》/g,
      "<ruby>$1<rp>（</rp><rt>$2</rt><rp>）</rp></ruby>"
    );

    // 3) 漢字《ルビ》 (なろう系)
    text = text.replace(
      /([一-龠々ヶ]+)《([^》]+)》/g,
      "<ruby>$1<rp>（</rp><rt>$2</rt><rp>）</rp></ruby>"
    );

    return text;
  };

  // 段落HTML化
  const htmlOf = (paras) => paras.map((p) => `<p>${p}</p>`).join("");

  // ==========================
  // Paginator
  // ==========================
  const createMeasurer = () => {
    const el = document.createElement("div");
    el.className = "novel-block";
    el.style.position = "absolute";
    el.style.left = "-99999px";
    el.style.top = "0";
    el.style.visibility = "hidden";
    el.style.overflow = "visible"; // 計測用
    document.body.appendChild(el);
    return el;
  };

  // 縦書きでは「左方向（幅）」にはみ出すのが本質なので幅優先で見る
  const isOverflow = (measurer, paras) => {
    measurer.innerHTML = htmlOf(paras);
    return measurer.scrollWidth > measurer.clientWidth || measurer.scrollHeight > measurer.clientHeight;
  };

  const renderPage = (outputArea, html, pageNum) => {
    const page = document.createElement("div");
    page.className = "novel-block";
    page.innerHTML = `${html}<div class="page-number">- ${pageNum} -</div>`;
    outputArea.appendChild(page);
  };

  const paginate = (rawText, outputArea) => {
    const measurer = createMeasurer();

    const lines = normalizeLines(convertInlineMarks(rawText))
      .map((s) => s.trimEnd())
      .filter((s) => s.trim() !== "");

    let pageNum = 1;
    let current = [];

    const flush = () => {
      if (!current.length) return;
      renderPage(outputArea, htmlOf(current), pageNum++);
      current = [];
    };

    for (const line of lines) {
      const token = line.trim();

      // 改ページ
      if (token === PAGE_MARKER) {
        flush();
        continue;
      }

      // 空行マーカー
      if (token === BLANK_MARKER) {
        current.push("　"); // 全角スペースで1行確保
        if (isOverflow(measurer, current)) {
          current.pop();
          flush();
          current.push("　");
        }
        continue;
      }

      // 通常段落
      current.push(line);

      if (!isOverflow(measurer, current)) continue;

      // 溢れたので戻してページ確定
      current.pop();
      flush();

      // その段落が長すぎる場合は文単位で分割して詰める
      const pieces = splitBySentence(line);
      let buf = "";

      for (const s of pieces) {
        const candidate = buf + s;

        if (buf === "") {
          current.push(candidate);
        } else {
          current[current.length - 1] = candidate;
        }

        if (isOverflow(measurer, current)) {
          if (buf === "") {
            // 1文ですら入らない（ほぼ起きないが保険）
            current.pop();
            flush();
            current.push(s);
            buf = s;
          } else {
            // candidateをbufに戻して確定
            current[current.length - 1] = buf;
            flush();
            current.push(s);
            buf = s;
          }
        } else {
          buf = candidate;
        }
      }
    }

    flush();
    measurer.remove();
  };

  // ==========================
  // Theme toggle
  // ==========================
  const applyTheme = (btn, mode) => {
    document.body.classList.toggle("dark-mode", mode === "dark");
    if (!btn) return;

    // 見た目をJSでベタ書きしない（CSSに寄せる）
    btn.textContent = mode === "dark" ? "🌞 通常モード" : "🌙 夜間モード";
    btn.setAttribute("aria-pressed", mode === "dark" ? "true" : "false");
  };

  const setupThemeToggle = () => {
    const btn = $("#theme-toggle") || $(".theme-btn");
    if (!btn) return;

    const saved = localStorage.getItem(THEME_KEY);
    applyTheme(btn, saved === "dark" ? "dark" : "light");

    btn.addEventListener("click", () => {
      const next = document.body.classList.contains("dark-mode") ? "light" : "dark";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(btn, next);
    });
  };

  // ==========================
  // Side menu toggle (if exists)
  // ==========================
  const setupSideMenu = () => {
    const sideMenu = $(".side-menu");
    const toggle = $(".menu-toggle");
    if (!sideMenu || !toggle) return;

    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      sideMenu.classList.toggle("open");
    });

    document.addEventListener("click", () => {
      sideMenu.classList.remove("open");
    });
  };

  // ==========================
  // Keyboard paging
  // ==========================
  const setupKeyboardPaging = () => {
    const pages = $$(".novel-block");
    if (!pages.length) return;

    pages.forEach((p) => p.setAttribute("tabindex", "0"));

    // 今一番見えているページを探す
    const getCurrentIndex = () => {
      let bestIdx = 0;
      let best = -Infinity;

      pages.forEach((page, i) => {
        const r = page.getBoundingClientRect();
        const visible = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
        if (visible > best) {
          best = visible;
          bestIdx = i;
        }
      });
      return bestIdx;
    };

    const goTo = (idx) => {
      idx = Math.max(0, Math.min(idx, pages.length - 1));
      const page = pages[idx];

      const y = window.scrollY + page.getBoundingClientRect().top;
      window.scrollTo({ top: y, behavior: "smooth" });

      window.setTimeout(() => page.focus({ preventScroll: true }), 250);
    };

    document.addEventListener("keydown", (e) => {
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;

      const key = e.key;
      if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "PageDown" && key !== "PageUp") return;

      e.preventDefault();
      const cur = getCurrentIndex();
      if (key === "ArrowDown" || key === "PageDown") goTo(cur + 1);
      else goTo(cur - 1);
    });
  };

  // ==========================
  // Boot
  // ==========================
  document.addEventListener("DOMContentLoaded", () => {
    const rawEl = $("#raw-content");
    const outputArea = $("#output-area");

    if (rawEl && outputArea) {
      const rawText = rawEl.value || "";
      paginate(rawText, outputArea);
    }

    setupThemeToggle();
    setupSideMenu();
    setupKeyboardPaging();
  });
})();
