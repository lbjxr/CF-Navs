
    (function () {
      "use strict";

      var STORAGE_KEY = "cf-navs:guide-seen";
      var currentStep = 0;
      var currentLang = "zh";
      var guideConfig = window.__CF_NAVS_GUIDE_CONFIG__ || null;
      var appearanceParams = new URLSearchParams(window.location.search);
      var isEmbedded = Boolean(guideConfig && guideConfig.embedded) ||
        (appearanceParams.get("embedded") === "1" && window.parent !== window);
      var currentCardStyle = "info";

      function applyGuideAppearance() {
        var root = document.documentElement;
        var backdrop = document.getElementById("guideBackdrop");
        var guideRoot = document.getElementById("guideRoot");
        var themeValue = guideConfig ? guideConfig.theme : appearanceParams.get("theme");
        var cardStyleValue = guideConfig ? guideConfig.cardStyle : appearanceParams.get("cardStyle");
        var theme = themeValue === "dark" ? "dark" : "light";
        var cardStyle = cardStyleValue === "icon" ? "icon" : "info";
        var accent = guideConfig ? guideConfig.accentColor || "" : appearanceParams.get("accent") || "";

        currentCardStyle = cardStyle;
        root.setAttribute("data-guide-theme", theme);
        if (backdrop) backdrop.setAttribute("data-theme", theme);
        if (guideRoot) guideRoot.setAttribute("data-card-style", cardStyle);
        if (/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(accent)) {
          if (backdrop) backdrop.style.setProperty("--accent", accent);
        }
      }

      function applyGuideSvgTheme(svg) {
        return svg
          .replace(/(<text\b[^>]*\bfill=")#3d7a52("\s*[^>]*>)/g, "$1var(--accent-strong)$2")
          .replaceAll("#3d7a52", "var(--accent)")
          .replaceAll("#235334", "var(--accent-strong)")
          .replaceAll("#d7e4d3", "var(--stage-bg)")
          .replaceAll("#e6f2ea", "var(--accent-soft)")
          .replaceAll("rgba(61,122,82,0.16)", "var(--accent-soft)")
          .replaceAll("rgba(61,122,82,0.35)", "var(--accent-glow)");
      }

      // Six guide steps, with the examples kept separate from live account data.
      var stepsData = [
        {
          num: 1,
          zh: {
            title: "搜索，一触即达",
            desc: "在搜索框输入关键词，页面会即时筛选分类与书签。点击左侧引擎按钮展开列表，选择后保留关键词；点击“网页搜索”或在输入框按 Enter，可在新标签页搜索网页。",
            tip: "清除按钮由浏览器提供，外观可能不同；首页仅显示匹配结果。要选网页搜索引擎，需先配置至少两个引擎。"
          },
          en: {
            title: "Search & Filter Instantly",
            desc: "Type in the search box to filter bookmarks instantly. Changing the engine on the left keeps your query. Click Web Search or press Enter in the field to search the web in a new tab.",
            tip: "The browser provides the clear control, which may look different. The home page shows matching bookmarks; the engine picker requires at least two configured engines."
          }
        },
        {
          num: 2,
          zh: {
            title: "分类浏览与二级子分类切换",
            desc: "点击一级分类名称跳转到对应分组；带子分类的分类旁有独立 ▾ 按钮。点击它展开菜单，选择子分类后菜单关闭并显示该分类内容。",
            tip: "主分类会定位到对应分组并重置到父分类；▾ 只开关菜单，不改变选中内容。选择子项后才切换到子分类。"
          },
          en: {
            title: "Category Bar & Subcategory Menu",
            desc: "Click a primary category to jump to its group. Categories with children have a separate ▼ button; choose a child from the opened submenu.",
            tip: "The primary category jumps to its group and selects the root. The separate arrow only toggles the submenu; choosing a child changes the selection."
          }
        },
        {
          num: 3,
          zh: {
            title: "书签卡片与右键“编辑”",
            desc: "左键点书签卡片可打开网站。要修改书签，先右键点卡片，再左键点菜单中的“编辑”；管理员进入编辑弹窗，未登录时先提示登录。",
            tip: "实测细节：编辑弹窗支持 Favicon.im、文字图标、Google、Iconify 四种图标源，以及描述“始终显示 / 悬停显示 / 隐藏”。"
          },
          en: {
            title: "Bookmark Cards & Right-Click Edit",
            desc: "Left-click a card to open its site. To change a bookmark, right-click the card and then left-click Edit. Admins see the editor; signed-out visitors are prompted to sign in first.",
            tip: "The editor supports four icon sources and description policies for always shown, hover shown, or hidden."
          }
        },
        {
          num: 4,
          zh: {
            title: "Spotlight 全局快捷搜索",
            desc: "在首页按 Ctrl+K（Mac 为 ⌘K）或 / 唤起 Spotlight，输入框自动聚焦。点击结果即可打开书签，也可用 ↑ ↓ 选择、Enter 打开。",
            tip: "鼠标悬停结果行会高亮，左键点击才会打开；空查询时“常用书签”只是范围提示，结果显示书签所属的末级分类。"
          },
          en: {
            title: "Global Spotlight Search (Ctrl+K)",
            desc: "On the home page, press Ctrl+K (⌘K on Mac) or / to open Spotlight and focus its search field. Click a result, or select it with ↑ ↓ and open it with Enter.",
            tip: "Hovering a result highlights it; clicking opens it. 'Frequent Bookmarks' is a read-only scope label for an empty query, and rows show the leaf category."
          }
        },
        {
          num: 5,
          zh: {
            title: "个性化设置与实时预览",
            desc: "管理员登录后打开“管理后台 → 站点设置 → 外观与卡片”。点击可见配色或书签卡片风格，右侧首页预览随即更新，无需先保存；导航位置在“布局与导航”中设置。",
            tip: "实测细节：修改外观、背景遮罩或“经常访问”展示数量后，可在保存前通过实时预览直接检查未保存效果。"
          },
          en: {
            title: "Personalization & Live Preview",
            desc: "After signing in, open Admin → Site Settings → Theme & Cards. Click a visible preset or bookmark card style to preview it before saving. Navigation position lives under Layout & Nav.",
            tip: "Detail: Preview unsaved theme, layout, and 'Frequently Visited' changes in real time before saving."
          }
        },
        {
          num: 6,
          zh: {
            title: "开始使用吧！右上角随时回看",
            desc: "用鼠标时，悬停右上角的设置按钮，再左键点“？”打开指南；使用触屏时，先轻点设置按钮展开，再轻点“？”。",
            tip: "关闭指南后会记为已读。操作组里还可以切换主题，或进入管理员登录和后台。"
          },
          en: {
            title: "You're All Set! Revisit Anytime",
            desc: "With a mouse, hover over the top-right settings button, then left-click ? to open this guide. On a touchscreen, tap the settings button and then tap ?.",
            tip: "Closing this guide marks it as seen. The same group includes theme and admin actions."
          }
        }
      ];

      // Reusable SVG cursor and one ring per demonstrated click.
      function renderPointer(step, clicks) {
        var targets = clicks.map(function ([number, targetX, targetY]) {
          return '--click-' + number + ':' + targetX + 'px,' + targetY + 'px;';
        }).join("");
        var ripples = clicks.map(function ([number, targetX, targetY]) {
          return '<circle class="anim-ripple' + number + '-s' + step + '" cx="' + targetX + '" cy="' + targetY + '" r="4" fill="none" stroke-width="2.5" />';
        }).join("");
        return (
          ripples +
          '<g class="anim-cursor-s' + step + '" style="' + targets + '">' +
            '<path d="M0,0 L0,20 L5.2,15.5 L9.2,24 L12.5,22.5 L8.5,14 L15,14 Z" fill="#1e293b" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round" />' +
          '</g>'
        );
      }

      // Build the illustrated SVG for the active step.
      function getStepSvg(stepIndex, lang) {
        var isEn = lang === "en";

        if (stepIndex === 0) {
          // STEP 1: Type to filter, then change the search engine without clearing the query.
          return (
            '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Top Search Bar and Instant Filter" : "顶部搜索框与实时匹配过滤示意图") + '">' +
              '<rect width="760" height="330" rx="14" fill="#d7e4d3" />' +

              /* Mini Browser Header */
              '<rect x="20" y="14" width="720" height="28" rx="8" fill="rgba(255,255,255,0.72)" />' +
              '<circle cx="36" cy="28" r="4.5" fill="#ef4444"/><circle cx="50" cy="28" r="4.5" fill="#f59e0b"/><circle cx="64" cy="28" r="4.5" fill="#22c55e"/>' +
              '<text x="380" y="32" text-anchor="middle" font-size="11" fill="#4e6151" font-weight="600">' + (isEn ? "CF-Navs · Example site" : "CF-Navs · 示例站点") + '</text>' +

              /* Hero Title */
              '<text x="330" y="68" text-anchor="middle" font-size="17" font-weight="700" fill="#1f2d22">' + (isEn ? "CF-Navs (Eye-Care Theme)" : "CF-Navs（护眼主题）") + '</text>' +

              /* Step 1 Number Badge + Arrow pointing to Search Box */
              '<circle cx="48" cy="105" r="15" fill="#e85d3f" />' +
              '<text x="48" y="110" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">1</text>' +
              '<path d="M67,105 L88,105" stroke="#e85d3f" stroke-width="2.2" stroke-linecap="round" />' +
              '<polygon points="93,105 85,101 85,109" fill="#e85d3f" />' +

              /* Main Search Bar Container (x=98..568, y=82..128) */
              '<rect class="anim-s1-focus" x="98" y="82" width="470" height="46" rx="13" fill="#ffffff" stroke="#b9d1be" stroke-width="2" />' +

              /* Left Search Engine Selector Button */
              '<rect x="106" y="89" width="118" height="32" rx="9" fill="#e6f1e8" stroke="#b9d1be" stroke-width="1" />' +
              '<g class="anim-s1-engine-current">' +
                '<circle cx="122" cy="105" r="7" fill="#4285f4" />' +
                '<text x="122" y="109" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">G</text>' +
                '<text x="134" y="109" font-size="11.5" font-weight="700" fill="#1f2d22">Google ▾</text>' +
              '</g>' +
              '<g class="anim-s1-engine-selected">' +
                '<circle cx="122" cy="105" r="7" fill="#008373" />' +
                '<text x="122" y="109" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">B</text>' +
                '<text x="134" y="109" font-size="11.5" font-weight="700" fill="#1f2d22">Bing ▾</text>' +
              '</g>' +

              /* Search Keyword Input Area (Clean typed keyword + caret) */
              '<text class="anim-s1-placeholder" x="238" y="110" font-size="13" fill="#879589">' + (isEn ? "Type to filter bookmarks" : "输入关键词筛选收藏") + '</text>' +
              '<text class="anim-s1-query" x="238" y="110" font-size="14" font-weight="700" fill="#1f2d22">NodeLoc</text>' +
              '<line class="anim-s1-empty-caret" x1="236" y1="95" x2="236" y2="115" stroke="#3d7a52" stroke-width="2" />' +
              '<line class="anim-s1-caret" x1="298" y1="95" x2="298" y2="115" stroke="#3d7a52" stroke-width="2" />' +

              /* Clear (×) Button + Search Submit Button */
              '<g class="anim-s1-clear">' +
                '<circle cx="480" cy="105" r="9" fill="#edf3ee" />' +
                '<text x="480" y="109" text-anchor="middle" font-size="12" font-weight="700" fill="#5a6d5d">×</text>' +
              '</g>' +
              '<g class="anim-s1-submit">' +
                '<rect x="492" y="89" width="68" height="32" rx="9" fill="#3d7a52" />' +
                '<text x="526" y="109" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--badge-text)">' + (isEn ? "Web Search" : "网页搜索") + '</text>' +
              '</g>' +

              /* Web search is separate from filtering the bookmarks. */
              '<rect x="584" y="72" width="154" height="84" rx="12" fill="rgba(255,255,255,0.92)" stroke="#b8ccb9" stroke-width="1.2" />' +
              '<text x="598" y="95" font-size="11" font-weight="700" fill="#3d7a52">' + (isEn ? "External web search" : "网页搜索") + '</text>' +
              '<text x="598" y="115" font-size="10.5" fill="#4e6151">' + (isEn ? "Click or press Enter" : "点击按钮或按 Enter") + '</text>' +
              '<text x="598" y="133" font-size="10.5" fill="#4e6151">' + (isEn ? "Results open in a new tab" : "结果会在新标签页打开") + '</text>' +

              /* Non-matching cards disappear when the query is applied. */
              '<rect x="24" y="172" width="712" height="142" rx="14" fill="rgba(255,255,255,0.55)" />' +
              '<text class="anim-s1-unfiltered" x="42" y="196" font-size="13" font-weight="700" fill="#1f2d22">' + (isEn ? "Bookmarks" : "书签区域") + '</text>' +
              '<text class="anim-s1-results" x="42" y="196" font-size="13" font-weight="700" fill="#1f2d22">' + (isEn ? "Matching bookmarks" : "关键词匹配结果") + '</text>' +

              /* Card 1 (Matched & Highlighted) */
              '<rect x="42" y="208" width="214" height="58" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="54" y="219" width="36" height="36" rx="9" fill="#3d7a52" />' +
              '<text x="72" y="242" text-anchor="middle" font-size="13" font-weight="700" fill="var(--badge-text)">NL</text>' +
              '<text x="100" y="234" font-size="13" font-weight="700" fill="#1f2d22">NodeLoc</text>' +
              '<text x="100" y="251" font-size="11" fill="#5e7261">' + (isEn ? "NodeLoc Forum" : "NodeLoc 论坛") + '</text>' +

              '<g class="anim-s1-unfiltered">' +
              '<rect x="272" y="208" width="214" height="58" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="284" y="219" width="36" height="36" rx="9" fill="#24292f" />' +
              '<text x="302" y="242" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">GH</text>' +
              '<text x="330" y="234" font-size="13" font-weight="700" fill="#1f2d22">CF-Navs</text>' +
              '<text x="330" y="251" font-size="11" fill="#5e7261">' + (isEn ? "Open source project" : "开源项目") + '</text>' +

              '<rect x="502" y="208" width="216" height="58" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="514" y="219" width="36" height="36" rx="9" fill="#f38020" />' +
              '<text x="532" y="242" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">CF</text>' +
              '<text x="560" y="234" font-size="13" font-weight="700" fill="#1f2d22">Cloudflare</text>' +
              '<text x="560" y="251" font-size="11" fill="#5e7261">Workers &amp; D1</text>' +
              '</g>' +

              /* Bottom Hint Row inside Stage */
              '<text x="42" y="294" font-size="11.5" fill="#3d7a52" font-weight="600">' +
                (isEn ? "Type to filter this page · Submit to search the web" : "输入关键词在当前页筛选 · 提交后才搜索网页") +
              '</text>' +

              '<g class="anim-s1-engine-menu">' +
                '<rect x="106" y="124" width="118" height="54" rx="9" fill="#ffffff" stroke="#b9d1be" stroke-width="1.2" filter="drop-shadow(0 6px 12px rgba(0,0,0,0.12))" />' +
                '<rect x="111" y="129" width="108" height="22" rx="6" fill="#e6f2ea" />' +
                '<text x="120" y="144" font-size="10.5" font-weight="700" fill="#235334">' + (isEn ? "Google (current)" : "Google（当前）") + '</text>' +
                '<rect class="anim-s1-engine-choice" x="111" y="153" width="108" height="20" rx="6" fill="#ffffff" />' +
                '<text x="120" y="168" font-size="10.5" fill="#4a5d4d">' + (isEn ? "Bing Search" : "Bing 必应搜索") + '</text>' +
              '</g>' +
              renderPointer(1, [[1, 305, 105], [2, 164, 105], [3, 164, 162]]) +
            '</svg>'
          );
        }

        if (stepIndex === 1) {
          // STEP 2: Jump to a category, then use its separate submenu toggle.
          return (
            '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Click a category, then click the arrow and choose a subcategory" : "点击一级分类，再点击箭头并选择子分类") + '">' +
              '<rect width="760" height="330" rx="14" fill="#d7e4d3" />' +

              /* 1. Top Sticky Category Bar (Real CF-Navs 示例站点 Layout) */
              '<rect x="24" y="22" width="712" height="56" rx="14" fill="rgba(255,255,255,0.9)" stroke="#ffffff" stroke-width="1.5" />' +

              /* Pill 1: CF-Navs项目地址 5 */
              '<rect x="36" y="34" width="136" height="32" rx="9" fill="#edf3ec" />' +
              '<circle cx="52" cy="50" r="6" fill="#3d7a52" />' +
              '<text x="64" y="54" font-size="11.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "CF-Navs Project 5" : "CF-Navs 项目 5") + '</text>' +

              /* Pill 2: 论坛导航 2 */
              '<rect x="180" y="34" width="90" height="32" rx="9" fill="#edf3ec" />' +
              '<text x="225" y="54" text-anchor="middle" font-size="11.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "Forums 2" : "论坛导航 2") + '</text>' +

              /* Pill 3 (ACTIVE): the active root category surface matches top navigation. */
              '<rect class="anim-s2-primary" x="278" y="32" width="108" height="36" rx="10" fill="#edf3ec" stroke="transparent" stroke-width="1.8" />' +
              '<text x="289" y="54" font-size="10.5" font-weight="700" fill="#1f2d22">' + (isEn ? "AI" : "AI 服务") + '</text>' +
              '<rect x="355" y="33" width="28" height="34" rx="7" fill="#edf3ec" stroke="#b9d1be" />' +
              '<text x="369" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="#4a5d4d">▾</text>' +

              /* Pill 4: MAC 45 */
              '<rect x="394" y="34" width="76" height="32" rx="9" fill="#edf3ec" />' +
              '<text x="432" y="54" text-anchor="middle" font-size="11.5" font-weight="600" fill="#4a5d4d">MAC 45</text>' +

              /* Pill 5: Coding 54 */
              '<rect x="478" y="34" width="88" height="32" rx="9" fill="#edf3ec" />' +
              '<text x="522" y="54" text-anchor="middle" font-size="11.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "Coding 54" : "编程 54") + '</text>' +

              /* Pill 6: 学习 34 */
              '<rect x="574" y="34" width="78" height="32" rx="9" fill="#edf3ec" />' +
              '<text x="613" y="54" text-anchor="middle" font-size="11.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "Learning 34" : "学习 34") + '</text>' +

              /* Step 2 Badge on Right of Top Nav */
              '<circle cx="702" cy="50" r="15" fill="#e85d3f" />' +
              '<text x="702" y="55" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">2</text>' +

              /* Category content scrolls into view independently of the pinned bar. */
              '<g class="anim-s2-content">' +
              '<rect x="24" y="92" width="712" height="218" rx="16" fill="rgba(255,255,255,0.68)" stroke="rgba(255,255,255,0.85)" />' +

              /* Category Header Bar: Primary Pill + Secondary Subcategory Pills */
              '<rect x="42" y="110" width="240" height="32" rx="9" fill="#f7faf7" stroke="#dce6dd" />' +
              '<text class="anim-s2-parent-results" x="56" y="130" font-size="12" font-weight="700" fill="#4a5d4d">' + (isEn ? "AI Services · 27 bookmarks" : "AI 服务 · 27 个站点") + '</text>' +
              '<g class="anim-s2-selected"><text x="56" y="130" font-size="12" font-weight="700" fill="#235334">' + (isEn ? "AI subcategory · 5 bookmarks (sample)" : "ai子分类 · 5 个站点（下方为示意）") + '</text></g>' +

              /* Callout Note on Right of Subcategory Row */
              '<rect x="512" y="110" width="204" height="32" rx="8" fill="rgba(61,122,82,0.12)" />' +
              '<text x="614" y="130" text-anchor="middle" font-size="11" font-weight="600" fill="#235334">' +
                (isEn ? "Use the arrow in the bar to pick a child" : "点击导航栏的箭头选择子分类") +
              '</text>' +

              /* Bookmark Cards Grid inside Category Section (3x2 clean grid) */
              '<g class="anim-s2-parent-cards">' +
              '<rect x="42" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="54" y="169" width="36" height="36" rx="9" fill="#10a37f" />' +
              '<text x="72" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">AI</text>' +
              '<text x="102" y="183" font-size="13" font-weight="700" fill="#1f2d22">ChatGPT</text>' +
              '<text x="102" y="201" font-size="11" fill="#647868">' + (isEn ? "OpenAI Official Chat" : "OpenAI 官方对话服务") + '</text>' +

              '<rect x="273" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="285" y="169" width="36" height="36" rx="9" fill="#d97757" />' +
              '<text x="303" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">CL</text>' +
              '<text x="333" y="183" font-size="13" font-weight="700" fill="#1f2d22">Claude 3.7</text>' +
              '<text x="333" y="201" font-size="11" fill="#647868">' + (isEn ? "Anthropic Coding Assistant" : "Anthropic 编程与写作助手") + '</text>' +

              '<rect x="504" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="516" y="169" width="36" height="36" rx="9" fill="#2563eb" />' +
              '<text x="534" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">GM</text>' +
              '<text x="564" y="183" font-size="13" font-weight="700" fill="#1f2d22">Gemini Pro</text>' +
              '<text x="564" y="201" font-size="11" fill="#647868">' + (isEn ? "Google Multimodal AI" : "Google 多模态大模型") + '</text>' +

              '<rect x="42" y="230" width="214" height="62" rx="12" fill="rgba(255,255,255,0.9)" />' +
              '<rect x="54" y="243" width="36" height="36" rx="9" fill="#6366f1" />' +
              '<text x="72" y="266" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">MJ</text>' +
              '<text x="102" y="257" font-size="13" font-weight="700" fill="#1f2d22">Midjourney</text>' +
              '<text x="102" y="275" font-size="11" fill="#647868">' + (isEn ? "AI Art Generation" : "AI 视觉与插画生成") + '</text>' +

              '<rect x="273" y="230" width="214" height="62" rx="12" fill="rgba(255,255,255,0.9)" />' +
              '<rect x="285" y="243" width="36" height="36" rx="9" fill="#0ea5e9" />' +
              '<text x="303" y="266" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">PX</text>' +
              '<text x="333" y="257" font-size="13" font-weight="700" fill="#1f2d22">Perplexity</text>' +
              '<text x="333" y="275" font-size="11" fill="#647868">' + (isEn ? "AI Answer Engine" : "AI 实时搜索引擎") + '</text>' +

              '</g>' +

              '<g class="anim-s2-child-results">' +
              '<rect x="42" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="54" y="169" width="36" height="36" rx="9" fill="#0ea5e9" />' +
              '<text x="72" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">AI</text>' +
              '<text x="102" y="183" font-size="13" font-weight="700" fill="#1f2d22">' + (isEn ? "AI Docs" : "AI 文档") + '</text>' +
              '<text x="102" y="201" font-size="11" fill="#647868">' + (isEn ? "Example result" : "示意书签 · 结果示例") + '</text>' +

              '<rect x="273" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="285" y="169" width="36" height="36" rx="9" fill="#8b5cf6" />' +
              '<text x="303" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">AI</text>' +
              '<text x="333" y="183" font-size="13" font-weight="700" fill="#1f2d22">' + (isEn ? "AI Assistant" : "AI 助手") + '</text>' +
              '<text x="333" y="201" font-size="11" fill="#647868">' + (isEn ? "Example result" : "示意书签 · 结果示例") + '</text>' +

              '<rect x="504" y="156" width="214" height="62" rx="12" fill="#ffffff" stroke="#b9d1be" />' +
              '<rect x="516" y="169" width="36" height="36" rx="9" fill="#10b981" />' +
              '<text x="534" y="192" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">AI</text>' +
              '<text x="564" y="183" font-size="13" font-weight="700" fill="#1f2d22">' + (isEn ? "AI Creation" : "AI 创作") + '</text>' +
              '<text x="564" y="201" font-size="11" fill="#647868">' + (isEn ? "Example result" : "示意书签 · 结果示例") + '</text>' +
              '<text x="380" y="250" text-anchor="middle" font-size="11" font-weight="600" fill="#5a6d5d">' + (isEn ? "Example · Now showing bookmarks in the child category" : "示意：已定位到该分类，显示所选子分类的书签") + '</text>' +
              '</g>' +
              '</g>' +

              '<g class="anim-s2-submenu">' +
                '<rect x="278" y="74" width="220" height="94" rx="10" fill="#ffffff" stroke="#b9d1be" stroke-width="1.2" filter="drop-shadow(0 6px 12px rgba(0,0,0,0.12))" />' +
                '<rect class="anim-s2-submenu-hover" x="284" y="80" width="208" height="38" rx="6" fill="#ffffff" />' +
                '<text class="anim-s2-child-hover" x="296" y="103" font-size="12" font-weight="700" fill="#235334">' + (isEn ? "AI subcategory" : "ai子分类") + ' <tspan font-size="10.5">5</tspan></text>' +
                '<rect x="284" y="122" width="208" height="38" rx="6" fill="#ffffff" />' +
                '<text x="296" y="145" font-size="12" fill="#4a5d4d">' + (isEn ? "AI tools" : "AI工具集") + ' <tspan font-size="10.5">22</tspan></text>' +
              '</g>' +
              renderPointer(2, [[1, 325, 50], [2, 369, 50], [3, 350, 99]]) +
            '</svg>'
          );
        }

        if (stepIndex === 2) {
          var nodeLocBookmarkCard = currentCardStyle === "icon"
            ? '<rect x="114" y="56" width="70" height="70" rx="12" fill="var(--card-surface)" stroke="var(--accent)" stroke-width="2" />' +
              '<rect x="127" y="69" width="44" height="44" rx="11" fill="var(--accent)" />' +
              '<text x="149" y="97" text-anchor="middle" font-size="15" font-weight="700" fill="var(--badge-text)">NL</text>'
            : '<rect x="28" y="56" width="244" height="70" rx="14" fill="var(--card-surface)" stroke="var(--accent)" stroke-width="2" />' +
              '<rect x="42" y="69" width="44" height="44" rx="11" fill="var(--accent)" />' +
              '<text x="64" y="97" text-anchor="middle" font-size="15" font-weight="700" fill="var(--badge-text)">NL</text>' +
              '<text x="98" y="87" font-size="13.5" font-weight="700" fill="#1f2d22">NodeLoc</text>' +
              '<text x="98" y="106" font-size="11.5" fill="#647868">' + (isEn ? "NodeLoc Forum" : "NodeLoc论坛") + '</text>';
          return (
            '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Bookmark Card Right-Click Edit and Edit Modal" : "书签卡片右键编辑菜单与编辑书签弹窗示意图") + '">' +
              '<rect width="760" height="330" rx="14" fill="#d7e4d3" />' +

              /* Left Column Header with Badge 3 */
              '<circle cx="42" cy="34" r="14" fill="#e85d3f" />' +
              '<text x="42" y="39" text-anchor="middle" font-size="12.5" font-weight="700" fill="#fff">3</text>' +
              '<text x="64" y="39" font-size="11.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Right-click card → Left-click Edit" : "右键点击卡片 → 左键点击“编辑”") + '</text>' +

              /* Card target reflects the configured information or icon-only style. */
              nodeLocBookmarkCard +

              (currentCardStyle === "icon"
                ? '<g class="anim-s3-context-menu">' +
                    '<rect x="122" y="120" width="54" height="48" rx="10" fill="#ffffff" stroke="#3d7a52" stroke-width="1.5" filter="drop-shadow(0 8px 16px rgba(0,0,0,0.12))" />' +
                    '<rect class="anim-s3-edit-hover" x="128" y="126" width="42" height="36" rx="7" fill="#e6f2ea" />' +
                    '<text x="149" y="149" text-anchor="middle" font-size="12.5" font-weight="700" fill="#235334">' + (isEn ? "Edit" : "编辑") + '</text>' +
                  '</g>'
                : '<g class="anim-s3-context-menu">' +
                    '<rect x="36" y="120" width="228" height="48" rx="10" fill="#ffffff" stroke="#3d7a52" stroke-width="1.5" filter="drop-shadow(0 8px 16px rgba(0,0,0,0.12))" />' +
                    '<rect class="anim-s3-edit-hover" x="42" y="126" width="216" height="36" rx="7" fill="#e6f2ea" />' +
                    '<text x="150" y="149" text-anchor="middle" font-size="12.5" font-weight="700" fill="#235334">' + (isEn ? "Edit" : "编辑") + '</text>' +
                  '</g>') +

              /* Card 2 (Placed cleanly at y=200..268) */
              '<rect x="28" y="200" width="244" height="68" rx="14" fill="rgba(255,255,255,0.82)" />' +
              '<rect x="42" y="212" width="44" height="44" rx="11" fill="#10a37f" />' +
              '<text x="64" y="240" text-anchor="middle" font-size="15" font-weight="700" fill="#fff">AI</text>' +
              '<text x="98" y="230" font-size="13.5" font-weight="700" fill="#1f2d22">ChatGPT</text>' +
              '<text x="98" y="249" font-size="11.5" fill="#647868">' + (isEn ? "OpenAI Official Service" : "OpenAI官方对话服务") + '</text>' +

              '<text x="28" y="294" font-size="11" fill="#4a5d4d" font-weight="600">' +
                (isEn ? "• Unauthenticated click prompts Admin Login" : "• 未登录时点击“编辑”会自动拉起管理员登录") +
              '</text>' +

              /* Right Side: Real Edit Bookmark Dialog (100% Crisp Opacity) */
              '<g class="anim-s3-editor">' +
              '<rect x="318" y="22" width="418" height="286" rx="16" fill="#ffffff" stroke="#9ab59e" stroke-width="1.5" />' +
              '<text x="338" y="48" font-size="13.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Edit Bookmark · NodeLoc" : "编辑书签 · NodeLoc") + '</text>' +
              '<line x1="318" y1="60" x2="736" y2="60" stroke="#e5ede6" stroke-width="1" />' +

              /* Row 1: Category (Move) & Bookmark Title */
              '<rect x="338" y="72" width="184" height="34" rx="8" fill="#f4f8f5" stroke="#d0ded2" />' +
              '<text x="348" y="93" font-size="11" font-weight="600" fill="#334636">' + (isEn ? "Category: Forums ▾" : "所属分类：论坛导航 ▾") + '</text>' +
              '<rect x="532" y="72" width="184" height="34" rx="8" fill="#f4f8f5" stroke="#d0ded2" />' +
              '<text x="542" y="93" font-size="11" font-weight="600" fill="#1f2d22">' + (isEn ? "Title: NodeLoc" : "标题：NodeLoc") + '</text>' +

              /* Row 2: URL & Private Link Checkbox */
              '<rect x="338" y="116" width="234" height="34" rx="8" fill="#f4f8f5" stroke="#d0ded2" />' +
              '<text x="348" y="137" font-size="11" fill="#4a5d4d">URL: https://forum.example/</text>' +
              '<rect x="582" y="116" width="134" height="34" rx="8" fill="#f4f8f5" stroke="#d0ded2" />' +
              '<rect x="592" y="126" width="14" height="14" rx="3" fill="#fff" stroke="#9ab59e" />' +
              '<text x="612" y="137" font-size="11" font-weight="700" fill="#235334">' + (isEn ? "Private Link" : "设为私密链接") + '</text>' +

              /* Row 3: Icon Source (Favicon.im / 文字图标 / Google / Iconify) */
              '<text x="338" y="170" font-size="11.5" font-weight="700" fill="#334636">' + (isEn ? "Icon Source (4 Options):" : "图标来源（支持 4 种方式切换）：") + '</text>' +
              '<rect x="338" y="178" width="88" height="28" rx="7" fill="#3d7a52" />' +
              '<text x="382" y="196" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">Favicon.im</text>' +
              '<rect x="434" y="178" width="86" height="28" rx="7" fill="#eef3ef" stroke="#d0ded2" />' +
              '<text x="477" y="196" text-anchor="middle" font-size="11" font-weight="600" fill="#4a5d4d">' + (isEn ? "Text Icon" : "文字图标") + '</text>' +
              '<rect x="528" y="178" width="86" height="28" rx="7" fill="#eef3ef" stroke="#d0ded2" />' +
              '<text x="571" y="196" text-anchor="middle" font-size="11" font-weight="600" fill="#4a5d4d">Google</text>' +
              '<rect x="622" y="178" width="94" height="28" rx="7" fill="#eef3ef" stroke="#d0ded2" />' +
              '<text x="669" y="196" text-anchor="middle" font-size="11" font-weight="600" fill="#4a5d4d">Iconify</text>' +

              /* Row 4: Description Display Policy */
              '<rect x="338" y="216" width="378" height="30" rx="8" fill="#f7faf7" stroke="#dce6dd" />' +
              '<text x="350" y="235" font-size="11" font-weight="600" fill="#4a5d4d">' +
                (isEn ? "Description:   ● Always Show     ○ On Hover     ○ Hide" : "描述显示策略： ● 始终显示     ○ 悬停显示     ○ 隐藏") +
              '</text>' +

              /* Row 5: Bottom Buttons (Delete on Left, Cancel & Save on Right) */
              '<rect x="338" y="258" width="68" height="32" rx="8" fill="#fee2e2" stroke="#fca5a5" />' +
              '<text x="372" y="278" text-anchor="middle" font-size="11.5" font-weight="700" fill="#dc2626">' + (isEn ? "Delete" : "删除") + '</text>' +
              '<rect x="562" y="258" width="70" height="32" rx="8" fill="#eef3ef" />' +
              '<text x="597" y="278" text-anchor="middle" font-size="11.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "Cancel" : "取消") + '</text>' +
              '<rect x="640" y="258" width="76" height="32" rx="8" fill="#3d7a52" />' +
              '<text x="678" y="278" text-anchor="middle" font-size="11.5" font-weight="700" fill="#ffffff">' + (isEn ? "Save" : "保存") + '</text>' +
              '</g>' +

              renderPointer(3, [[1, 155, 95], [2, currentCardStyle === "icon" ? 149 : 150, 144]]) +
            '</svg>'
          );
        }

        if (stepIndex === 3) {
          // STEP 4: Global Spotlight Search — Fixed Left Shortcut Card (Zero Overlap!)
          return (
            '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Spotlight Quick Search Modal" : "Spotlight 快捷搜索弹窗示意图") + '">' +
              /* Dark Frosted Overlay Backdrop */
              '<rect width="760" height="330" rx="14" fill="#1e2a22" />' +

              /* Left Panel: Dedicated Shortcut Instruction Card (x=22..202, y=24..306) */
              '<rect x="22" y="24" width="180" height="282" rx="14" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.14)" />' +

              /* Row 1: Badge 4 + Title (y=44..68) */
              '<circle cx="48" cy="54" r="14" fill="#e85d3f" />' +
              '<text x="48" y="59" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">4</text>' +
              '<text x="70" y="59" font-size="13" font-weight="700" fill="#ecfdf5">' + (isEn ? "Quick Summon" : "快捷键唤起") + '</text>' +

              /* Row 2: Animated [Ctrl] + [K] Keycaps using direct Y coordinates y=84..122 */
              '<g class="anim-key-s4">' +
                '<rect x="36" y="84" width="60" height="38" rx="9" fill="#334155" stroke="#94a3b8" stroke-width="1.5" />' +
                '<text x="66" y="108" text-anchor="middle" font-size="13.5" font-weight="700" fill="#f8fafc">Ctrl</text>' +
                '<text x="108" y="108" text-anchor="middle" font-size="14" font-weight="700" fill="#94a3b8">+</text>' +
                '<rect x="120" y="84" width="44" height="38" rx="9" fill="#3d7a52" stroke="#86efac" stroke-width="1.5" />' +
                '<text x="142" y="108" text-anchor="middle" font-size="14" font-weight="700" fill="var(--badge-text)">K</text>' +
              '</g>' +

              /* Row 3: Mac & Slash Shortcut Badges (y=140..208) */
              '<rect x="36" y="140" width="152" height="30" rx="8" fill="rgba(255,255,255,0.08)" />' +
              '<text x="112" y="159" text-anchor="middle" font-size="11.5" font-weight="600" fill="#d1fae5">' + (isEn ? "Mac Shortcut: ⌘ + K" : "Mac 快捷键：⌘ + K") + '</text>' +

              '<rect x="36" y="178" width="152" height="30" rx="8" fill="rgba(255,255,255,0.08)" />' +
              '<text x="112" y="197" text-anchor="middle" font-size="11.5" font-weight="600" fill="#d1fae5">' + (isEn ? "Or press  /  key" : "或直接按  /  键唤起") + '</text>' +

              /* Row 4: Keyboard Navigation Summary (y=222..288) */
              '<line x1="36" y1="222" x2="188" y2="222" stroke="rgba(255,255,255,0.12)" />' +
              '<text x="36" y="244" font-size="11" fill="#a7f3d0" font-weight="600">' + (isEn ? "• ↑ ↓ : Navigate results" : "• ↑ ↓ 键：上下切换结果") + '</text>' +
              '<text x="36" y="264" font-size="11" fill="#a7f3d0" font-weight="600">' + (isEn ? "• Enter : Open bookmark" : "• Enter 键：立即打开站点") + '</text>' +
              '<text x="36" y="284" font-size="11" fill="#a7f3d0" font-weight="600">' + (isEn ? "• Esc : Close Spotlight" : "• Esc 键：关闭搜索面板") + '</text>' +

              /* Right Panel: Centered White Spotlight Modal (x=218..738, y=24..306) */
              '<g class="anim-s4-spotlight">' +
              '<rect x="218" y="24" width="520" height="282" rx="16" fill="#ffffff" filter="drop-shadow(0 18px 36px rgba(0,0,0,0.4))" />' +

              /* Top Search Input Bar inside Spotlight (x=236..720, y=40..84) */
              '<rect x="236" y="40" width="484" height="44" rx="11" fill="#f4f8f5" stroke="#3d7a52" stroke-width="1.8" />' +
              '<circle cx="256" cy="62" r="7" fill="none" stroke="#3d7a52" stroke-width="2" />' +
              '<line x1="261" y1="67" x2="266" y2="72" stroke="#3d7a52" stroke-width="2" stroke-linecap="round" />' +
              '<text class="anim-s4-placeholder" x="278" y="67" font-size="13.5" font-weight="600" fill="#7b8794">' + (isEn ? "Search bookmarks..." : "搜索书签…") + '</text>' +
              '<g class="anim-s4-scope">' +
                '<rect x="628" y="48" width="82" height="28" rx="14" fill="#e6f2ea" stroke="#b9d1be" />' +
                '<text x="669" y="66" text-anchor="middle" font-size="11" font-weight="700" fill="#235334">' + (isEn ? "Frequent" : "常用书签") + '</text>' +
              '</g>' +

              '<g class="anim-s4-results">' +
              '<rect class="anim-row-s4" x="236" y="96" width="484" height="38" rx="10" fill="#e8f2ff" stroke="#93c5fd" stroke-width="1.2" />' +

              /* Result Row 1 (y=96..134) */
              '<rect x="248" y="102" width="26" height="26" rx="7" fill="#24292f" />' +
              '<text x="261" y="119" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">GH</text>' +
              '<text x="284" y="119" font-size="13" font-weight="700" fill="#1e293b">' + (isEn ? "AI Documentation" : "AI 使用文档") + '</text>' +
              '<text x="706" y="119" text-anchor="end" font-size="11" font-weight="600" fill="#64748b">' + (isEn ? "AI subcategory" : "ai子分类") + '</text>' +

              /* Result Row 2 (y=140..178) */
              '<rect x="248" y="146" width="26" height="26" rx="7" fill="#10a37f" />' +
              '<text x="261" y="163" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">AI</text>' +
              '<text x="284" y="163" font-size="13" font-weight="700" fill="#1e293b">' + (isEn ? "ChatGPT — AI Assistant" : "ChatGPT — AI 助手") + '</text>' +
              '<text x="706" y="163" text-anchor="end" font-size="11" font-weight="600" fill="#64748b">' + (isEn ? "AI subcategory" : "ai子分类") + '</text>' +

              /* Result Row 3 (y=184..222) */
              '<rect x="248" y="190" width="26" height="26" rx="7" fill="#f38020" />' +
              '<text x="261" y="207" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">CF</text>' +
              '<text x="284" y="207" font-size="13" font-weight="700" fill="#1e293b">' + (isEn ? "AI Tools" : "AI 工具集") + '</text>' +
              '<text x="706" y="207" text-anchor="end" font-size="11" font-weight="600" fill="#64748b">' + (isEn ? "AI tools" : "AI工具集") + '</text>' +

              /* Result Row 4 (y=228..266) */
              '<rect x="248" y="234" width="26" height="26" rx="7" fill="#3d7a52" />' +
              '<text x="261" y="251" text-anchor="middle" font-size="11" font-weight="700" fill="var(--badge-text)">NL</text>' +
              '<text x="284" y="251" font-size="13" font-weight="700" fill="#1e293b">' + (isEn ? "NodeLoc AI Community" : "NodeLoc AI 社区") + '</text>' +
              '<text x="706" y="251" text-anchor="end" font-size="11" font-weight="600" fill="#64748b">' + (isEn ? "AI community" : "AI社区") + '</text>' +
              '</g>' +

              /* Spotlight keyboard hints */
              '<line x1="218" y1="270" x2="738" y2="270" stroke="#e2e8f0" stroke-width="1" />' +
              '<text x="478" y="292" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">' +
                (isEn ? "↑ ↓ Select   •   Hover &amp; click / Enter to open" : "↑ ↓ 选择 · 鼠标悬停高亮 · 左键点击打开") +
              '</text>' +
              '</g>' +
              '<g class="anim-s4-opened">' +
                '<rect x="218" y="24" width="520" height="282" rx="16" fill="#f4f8f5" />' +
                '<rect x="236" y="39" width="140" height="27" rx="8" fill="#ffffff" stroke="#b9d1be" />' +
                '<text x="250" y="57" font-size="12" font-weight="700" fill="#1f2d22">ChatGPT</text>' +
                '<text x="390" y="57" font-size="14" fill="#4a5d4d">+</text>' +
                '<line x1="218" y1="76" x2="738" y2="76" stroke="#dce6dd" />' +
                '<text x="478" y="162" text-anchor="middle" font-size="18" font-weight="700" fill="#1f2d22">ChatGPT</text>' +
                '<text x="478" y="189" text-anchor="middle" font-size="12" fill="#4a5d4d">' + (isEn ? "Example: this bookmark opens in a new tab" : "示意：此书签在新标签页打开") + '</text>' +
              '</g>' +
              renderPointer(4, [[2, 410, 162]]) +
            '</svg>'
          );
        }

        if (stepIndex === 4) {
          var detailCardActive = currentCardStyle === "info";
          var styleTargetX = detailCardActive ? 393 : 279;
          var detailedPreview = '<rect x="598" y="158" width="112" height="36" rx="7" fill="#fff" fill-opacity=".88" />' +
            '<rect x="605" y="167" width="18" height="18" rx="5" fill="#3d7a52" />' +
            '<path d="M629 172h41 M629 180h63" stroke="#6f7f73" stroke-width="2.5" stroke-linecap="round" />' +
            '<rect x="598" y="204" width="112" height="36" rx="7" fill="#fff" fill-opacity=".88" />' +
            '<rect x="605" y="213" width="18" height="18" rx="5" fill="#2563eb" />' +
            '<path d="M629 218h34 M629 226h57" stroke="#6f7f73" stroke-width="2.5" stroke-linecap="round" />';
          var iconPreview = '<rect x="598" y="158" width="48" height="48" rx="7" fill="#fff" fill-opacity=".88" />' +
            '<rect x="612" y="172" width="20" height="20" rx="5" fill="#3d7a52" />' +
            '<rect x="658" y="158" width="48" height="48" rx="7" fill="#fff" fill-opacity=".88" />' +
            '<rect x="672" y="172" width="20" height="20" rx="5" fill="#2563eb" />';
          return (
            '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Click visible color presets and a card style to update the live preview" : "点击可见配色和卡片风格后，首页实时预览随之更新") + '">' +
              '<defs>' +
                '<linearGradient id="guideTeal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a5e6f7"/><stop offset="100%" stop-color="#d4f3ee"/></linearGradient>' +
                '<linearGradient id="guideMist" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d3eddc"/><stop offset="100%" stop-color="#dce9f7"/></linearGradient>' +
                '<linearGradient id="guideCoral" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fbcbd2"/><stop offset="100%" stop-color="#dbefff"/></linearGradient>' +
              '</defs>' +
              '<rect width="760" height="330" rx="14" fill="#d7e4d3" />' +

              /* Main Settings Panel Window */
              '<rect x="22" y="16" width="716" height="298" rx="16" fill="#ffffff" stroke="#b8ccb9" stroke-width="1.5" />' +

              '<circle cx="50" cy="44" r="14" fill="#e85d3f" />' +
              '<text x="50" y="49" text-anchor="middle" font-size="12.5" font-weight="700" fill="#fff">5</text>' +
              '<text x="74" y="48" font-size="12" font-weight="700" fill="#1f2d22">' + (isEn ? "Admin → Site Settings" : "管理后台 → 站点设置") + '</text>' +
              '<rect x="264" y="31" width="120" height="26" rx="7" fill="#3d7a52" />' +
              '<text x="324" y="48" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--badge-text)">' + (isEn ? "Theme &amp; Cards" : "外观与卡片") + '</text>' +
              '<rect x="393" y="31" width="120" height="26" rx="7" fill="#f3f7f4" />' +
              '<text x="453" y="48" text-anchor="middle" font-size="11" fill="#4a5d4d">' + (isEn ? "Layout &amp; Nav" : "布局与导航") + '</text>' +
              '<line x1="38" y1="66" x2="720" y2="66" stroke="#dce6dd" />' +

              '<text x="90" y="86" font-size="12" font-weight="700" fill="#1f2d22">' + (isEn ? "Glass themes" : "毛玻璃配色") + '</text>' +
              '<rect x="90" y="94" width="154" height="44" rx="9" fill="url(#guideTeal)" />' +
              '<text x="167" y="120" text-anchor="middle" font-size="11.5" font-weight="700" fill="#164e63">' + (isEn ? "Clear Teal" : "清透蓝绿") + '</text>' +
              '<g class="anim-s5-selected-teal">' +
                '<rect x="90" y="94" width="154" height="44" rx="9" fill="none" stroke="#155e75" stroke-width="2" />' +
                '<circle cx="232" cy="105" r="4" fill="#155e75" />' +
              '</g>' +

              '<rect x="258" y="94" width="154" height="44" rx="9" fill="url(#guideMist)" />' +
              '<text x="335" y="120" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1e4a41">' + (isEn ? "Mist Slate" : "晨雾石青") + '</text>' +
              '<g class="anim-s5-selected-mist">' +
                '<rect x="258" y="94" width="154" height="44" rx="9" fill="none" stroke="#0f766e" stroke-width="2" />' +
                '<circle cx="400" cy="105" r="4" fill="#0f766e" />' +
              '</g>' +

              '<rect x="426" y="94" width="154" height="44" rx="9" fill="url(#guideCoral)" />' +
              '<text x="503" y="120" text-anchor="middle" font-size="11.5" font-weight="700" fill="#702136">' + (isEn ? "Coral Sky" : "珊瑚晴空") + '</text>' +

              '<text x="90" y="166" font-size="12" font-weight="700" fill="#1f2d22">' + (isEn ? "Eye-care solid themes" : "护眼纯色配色") + '</text>' +

              '<rect x="90" y="176" width="154" height="44" rx="9" fill="#e8f0e3" stroke="#b9d1be" />' +
              '<text x="167" y="202" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Sage Green" : "纸页鼠尾草") + '</text>' +

              '<rect x="258" y="176" width="154" height="44" rx="9" fill="#f1e2de" stroke="#cbb9af" />' +
              '<text x="335" y="202" text-anchor="middle" font-size="11.5" font-weight="700" fill="#433024">' + (isEn ? "Warm Terracotta" : "温暖陶土") + '</text>' +
              '<g class="anim-s5-selected-clay">' +
                '<rect x="258" y="176" width="154" height="44" rx="9" fill="none" stroke="#94665f" stroke-width="2" />' +
                '<circle cx="400" cy="187" r="4" fill="#94665f" />' +
              '</g>' +

              '<rect x="426" y="176" width="154" height="44" rx="9" fill="#f2e8d6" stroke="#b8a878" />' +
              '<text x="503" y="202" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3f3822">' + (isEn ? "Autumn Wheat" : "澄澈秋麦") + '</text>' +

              '<rect x="90" y="240" width="490" height="64" rx="11" fill="#f7faf7" stroke="#dce6dd" />' +
              '<text x="104" y="260" font-size="11.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Bookmark Card Style" : "书签卡片风格") + '</text>' +
              '<g class="' + (detailCardActive ? "anim-s5-style-current" : "anim-s5-style-target") + '">' +
                '<rect x="226" y="267" width="106" height="30" rx="8" />' +
                '<text x="279" y="286" text-anchor="middle" font-size="11" font-weight="700">' + (isEn ? "Detailed" : "详情风格") + '</text>' +
              '</g>' +
              '<g class="' + (detailCardActive ? "anim-s5-style-target" : "anim-s5-style-current") + '">' +
                '<rect x="340" y="267" width="106" height="30" rx="8" />' +
                '<text x="393" y="286" text-anchor="middle" font-size="11" font-weight="700">' + (isEn ? "Minimal Icons" : "极简风格") + '</text>' +
              '</g>' +

              '<rect x="590" y="75" width="130" height="229" rx="11" fill="#f7faf7" stroke="#dce6dd" />' +
              '<text x="655" y="92" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Live Preview" : "首页实时预览") + '</text>' +
              '<rect class="anim-s5-preview-teal" x="594" y="100" width="122" height="168" rx="9" fill="url(#guideTeal)" />' +
              '<rect class="anim-s5-preview-mist" x="594" y="100" width="122" height="168" rx="9" fill="url(#guideMist)" />' +
              '<rect class="anim-s5-preview-clay" x="594" y="100" width="122" height="168" rx="9" fill="#f1e2de" />' +
              '<rect x="598" y="105" width="112" height="48" rx="7" fill="#fff" fill-opacity=".9" />' +
              '<text x="654" y="121" text-anchor="middle" font-size="10" font-weight="700" fill="#1f2d22">CF-Navs</text>' +
              '<rect x="600" y="125" width="100" height="13" rx="5" fill="#edf3ec" />' +
              '<g class="anim-s5-preview-current">' + (detailCardActive ? detailedPreview : iconPreview) + '</g>' +
              '<g class="anim-s5-preview-target">' + (detailCardActive ? iconPreview : detailedPreview) + '</g>' +
              '<text x="655" y="285" text-anchor="middle" font-size="10" fill="#4a5d4d">' + (isEn ? "Unsaved changes" : "未保存状态") + '</text>' +

              renderPointer(5, [[1, 335, 116], [2, 335, 198], [3, styleTargetX, 282]]) +
            '</svg>'
          );
        }

        return (
          '<svg class="guide-stage-svg" viewBox="0 0 760 330" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + (isEn ? "Hover over Settings, then click ? to reopen the guide" : "悬停设置按钮，再点击问号重新打开指南") + '">' +
            '<rect width="760" height="330" rx="14" fill="#d7e4d3" />' +

            /* Top Navigation Bar with Right Settings Trigger */
            '<rect x="24" y="20" width="712" height="52" rx="14" fill="rgba(255,255,255,0.9)" stroke="#ffffff" />' +
            '<rect x="38" y="34" width="96" height="26" rx="7" fill="#ffffff" stroke="#3d7a52" />' +
            '<rect x="43" y="40" width="3" height="14" rx="1.5" fill="#e85d3f" />' +
            '<text x="53" y="51" font-size="11" font-weight="700" fill="#1f2d22">' + (isEn ? "All Bookmarks" : "全部导航") + '</text>' +
            '<text x="150" y="51" font-size="11" font-weight="600" fill="#4a5d4d">' + (isEn ? "CF-Navs Project 5" : "CF-Navs 项目 5") + '</text>' +
            '<text x="272" y="51" font-size="11" font-weight="600" fill="#4a5d4d">' + (isEn ? "AI Services 27" : "AI 服务 27") + '</text>' +

            '<rect x="685" y="29" width="34" height="34" rx="9" fill="#e6f2ea" stroke="#3d7a52" stroke-width="1.5" />' +
            '<g transform="translate(690,34)" fill="none" stroke="#1f2d22" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="m9.5 3-.5 2-1.7 1-2-.6-2.5 4.2 1.5 1.4v2l-1.5 1.4 2.5 4.2 2-.6 1.7 1 .5 2h5l.5-2 1.7-1 2 .6 2.5-4.2-1.5-1.4v-2l1.5-1.4-2.5-4.2-2 .6-1.7-1-.5-2Z" />' +
              '<circle cx="12" cy="12" r="3" />' +
            '</g>' +

            /* Desktop action group appears to the left of the settings trigger on hover. */
            '<g class="anim-s6-actions">' +
              '<rect class="anim-s6-help" x="521" y="29" width="34" height="34" rx="9" fill="#ffffff" stroke="#9ab59e" />' +
              '<text x="538" y="51" text-anchor="middle" font-size="15" font-weight="800" fill="#1f2d22">?</text>' +
              '<rect x="567" y="29" width="34" height="34" rx="9" fill="#ffffff" stroke="#9ab59e" />' +
              '<text x="584" y="51" text-anchor="middle" font-size="12" font-weight="800" fill="#1f2d22">A</text>' +
              '<rect x="613" y="29" width="34" height="34" rx="9" fill="#ffffff" stroke="#9ab59e" />' +
              '<text x="630" y="51" text-anchor="middle" font-size="13" font-weight="700" fill="#1f2d22">⚙</text>' +
              '<text x="584" y="86" text-anchor="middle" font-size="10.5" font-weight="600" fill="#4a5d4d">' + (isEn ? "Guide · Theme · Admin / Login" : "使用指南 · 主题 · 管理 / 登录") + '</text>' +
            '</g>' +

            '<circle cx="474" cy="46" r="14" fill="#e85d3f" />' +
            '<text x="474" y="51" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">6</text>' +

            /* 4. Bottom-Right Back-to-Top Rounded Square Button (^) */
            '<rect x="684" y="264" width="36" height="36" rx="10" fill="rgba(255,255,255,0.9)" stroke="#9ab59e" stroke-width="1.2" />' +
            '<path d="M695,285 L702,277 L709,285" fill="none" stroke="#1f2d22" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />' +
            '<text x="672" y="286" text-anchor="end" font-size="11" font-weight="600" fill="#4a5d4d">' + (isEn ? "Back to Top" : "返回顶部") + '</text>' +

            /* Left Welcome & Admin Capabilities Summary (x=24..476) */
            '<rect x="24" y="88" width="454" height="102" rx="16" fill="rgba(255,255,255,0.92)" />' +
            '<circle cx="64" cy="139" r="22" fill="#3d7a52" />' +
            '<path d="M55,139 L62,146 L74,132" fill="none" stroke="var(--badge-text)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />' +
            '<text x="100" y="122" font-size="15.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Ready to use CF-Navs!" : "准备就绪，立即开启高效导航！") + '</text>' +
            '<text x="100" y="145" font-size="12" fill="#4a5d4d">' + (isEn ? "Close the guide to mark it as seen." : "关闭后会记为已读，下次访问不再自动弹出。") + '</text>' +
            '<text x="100" y="167" font-size="12" font-weight="700" fill="#235334">' + (isEn ? "Hover over Settings → Left-click ?" : "悬停设置按钮 → 左键点击“？”") + '</text>' +

            /* Two Bottom Feature Cards: Visit Analytics & Multi-Format Data Import */
            '<rect x="24" y="204" width="220" height="102" rx="14" fill="rgba(255,255,255,0.86)" />' +
            '<text x="40" y="230" font-size="12.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Visit Analytics (Admin)" : "访问统计分析（后台）") + '</text>' +
            '<text x="40" y="252" font-size="11" fill="#4a5d4d">' + (isEn ? "• Total clicks & visited/unvisited stats" : "• 累计总点击、已访问/零访问统计") + '</text>' +
            '<text x="40" y="271" font-size="11" fill="#4a5d4d">' + (isEn ? "• Top 20 most visited bookmarks" : "• 最常访问 Top 20 书签排行榜") + '</text>' +
            '<text x="40" y="290" font-size="11" fill="#4a5d4d">' + (isEn ? "• Auto 'Frequently Visited' on home" : "• 首页自动聚合“经常访问”站点") + '</text>' +

            '<rect x="258" y="204" width="220" height="102" rx="14" fill="rgba(255,255,255,0.86)" />' +
            '<text x="274" y="230" font-size="12.5" font-weight="700" fill="#1f2d22">' + (isEn ? "Data Backup & Import" : "数据备份与一键迁移") + '</text>' +
            '<text x="274" y="252" font-size="11" fill="#4a5d4d">' + (isEn ? "• Full CF-Navs JSON backup & restore" : "• CF-Navs JSON 完整备份与恢复") + '</text>' +
            '<text x="274" y="271" font-size="11" fill="#4a5d4d">' + (isEn ? "• One-click Sun-Panel data import" : "• 支持 Sun-Panel 数据一键转换") + '</text>' +
            '<text x="274" y="290" font-size="11" fill="#4a5d4d">' + (isEn ? "• Browser HTML bookmark import" : "• 支持浏览器书签 HTML 导入") + '</text>' +

            '<g class="anim-s6-opened">' +
              '<rect width="760" height="330" rx="14" fill="#0f172a" opacity=".3" />' +
              '<rect x="200" y="76" width="360" height="177" rx="14" fill="#ffffff" stroke="#b9d1be" />' +
              '<text x="222" y="104" font-size="14" font-weight="700" fill="#1f2d22">' + (isEn ? "CF-Navs User Guide" : "CF-Navs 使用指南") + '</text>' +
              '<rect x="510" y="87" width="29" height="26" rx="6" fill="#edf3ec" stroke="#3d7a52" />' +
              '<text x="525" y="105" text-anchor="middle" font-size="13" font-weight="700" fill="#1f2d22">×</text>' +
              '<line x1="200" y1="122" x2="560" y2="122" stroke="#dce6dd" />' +
              '<text x="222" y="146" font-size="12" font-weight="700" fill="#1f2d22">' + (isEn ? "1 · Search &amp; Filter Instantly" : "1 · 搜索，一触即达") + '</text>' +
              '<rect x="222" y="160" width="316" height="44" rx="8" fill="#edf3ec" />' +
              '<rect x="270" y="171" width="220" height="22" rx="7" fill="#ffffff" stroke="#b9d1be" />' +
              '<circle cx="236" cy="228" r="4" fill="#3d7a52" />' +
              '<circle cx="250" cy="228" r="4" fill="#b9d1be" />' +
              '<circle cx="264" cy="228" r="4" fill="#b9d1be" />' +
              '<rect x="465" y="215" width="73" height="26" rx="7" fill="#3d7a52" />' +
              '<text x="501.5" y="232" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--badge-text)">' + (isEn ? "Next" : "下一步") + '</text>' +
            '</g>' +
            renderPointer(6, [[2, 538, 46]]) +
          '</svg>'
        );
      }

      // Render Current Guide Step
      function renderGuideStep() {
        var stepObj = stepsData[currentStep];
        var copy = stepObj[currentLang];
        var isEn = currentLang === "en";

        document.getElementById("guideBackdrop").lang = isEn ? "en" : "zh-CN";
        document.getElementById("guideModalTitle").textContent = isEn ? "CF-Navs User Guide" : "CF-Navs 使用指南";
        document.getElementById("guideStepCounter").textContent =
          (isEn ? "Step " : "第 ") + (currentStep + 1) + " / " + stepsData.length + (isEn ? "" : " 步");
        document.getElementById("stepNumberBadge").textContent = String(stepObj.num);
        document.getElementById("stepHeading").textContent = copy.title;
        document.getElementById("stepDescription").textContent = copy.desc;
        document.getElementById("stepQuickTip").textContent = copy.tip;
        document.getElementById("replayAnimBtn").title = isEn ? "Replay the current step" : "重新播放当前步骤动效";
        document.getElementById("replayBtnLabel").textContent = isEn ? "Replay" : "重播动效";
        document.getElementById("guideMotionOff").textContent = isEn ? "Static preview" : "静态示意";
        document.getElementById("guideCloseBtn").setAttribute("aria-label", isEn ? "Close guide" : "关闭指南");
        document.getElementById("guideCloseBtn").title = isEn ? "Close (Esc)" : "关闭 (Esc)";
        document.getElementById("guideLangSwitch").setAttribute("aria-label", isEn ? "Language" : "语言切换");
        document.getElementById("langZhBtn").setAttribute("aria-pressed", String(!isEn));
        document.getElementById("langEnBtn").setAttribute("aria-pressed", String(isEn));
        document.getElementById("guideDotsContainer").setAttribute("aria-label", isEn ? "Guide steps" : "指南步骤指示器");
        document.getElementById("keyboardHintText").innerHTML = isEn
          ? 'Keys <kbd class="guide-kbd-key">◀</kbd> <kbd class="guide-kbd-key">▶</kbd> to switch · <kbd class="guide-kbd-key">Esc</kbd> to close'
          : '键盘 <kbd class="guide-kbd-key">◀</kbd> <kbd class="guide-kbd-key">▶</kbd> 切换步骤 · <kbd class="guide-kbd-key">Esc</kbd> 关闭';

        // Stage SVG
        var stageWrap = document.getElementById("guideStageWrap");
        stageWrap.setAttribute("data-card-style", currentCardStyle);
        stageWrap.innerHTML = applyGuideSvgTheme(getStepSvg(currentStep, currentLang));

        // Dots
        var dotsContainer = document.getElementById("guideDotsContainer");
        dotsContainer.innerHTML = stepsData
          .map(function (_, idx) {
            var activeClass = idx === currentStep ? "guide-dot active" : "guide-dot";
            var label = isEn ? "Go to step " + (idx + 1) : "跳转到第 " + (idx + 1) + " 步";
            return (
              '<button type="button" class="' +
              activeClass +
              '" data-step-idx="' +
              idx +
              '" aria-label="' +
              label +
              '"></button>'
            );
          })
          .join("");

        // Buttons
        var prevBtn = document.getElementById("guidePrevBtn");
        var nextBtn = document.getElementById("guideNextBtn");
        var skipBtn = document.getElementById("guideSkipBtn");

        prevBtn.disabled = currentStep === 0;
        prevBtn.textContent = isEn ? "Previous" : "上一步";
        skipBtn.textContent = isEn ? "Skip" : "跳过";

        if (currentStep === stepsData.length - 1) {
          nextBtn.textContent = isEn ? "Get Started" : "开始使用";
          skipBtn.style.visibility = "hidden";
        } else {
          nextBtn.textContent = isEn ? "Next" : "下一步";
          skipBtn.style.visibility = "visible";
        }
      }

      // Close the guide and record that the visitor has seen it.
      function closeGuide() {
        try {
          localStorage.setItem(STORAGE_KEY, "1");
        } catch (_err) {
          /* ignore storage quota / sandbox restrictions */
        }
        var backdrop = document.getElementById("guideBackdrop");
        if (backdrop) backdrop.classList.add("is-hidden");
        if (isEmbedded) {
          window.dispatchEvent(new CustomEvent("cf-navs:guide:close"));
        } else {
          window.location.assign(new URL("../", window.location.href).toString());
        }
      }

      // Open Guide
      function openGuide(resetToFirst) {
        if (resetToFirst) {
          currentStep = 0;
        }
        renderGuideStep();
        var backdrop = document.getElementById("guideBackdrop");
        if (backdrop) {
          backdrop.classList.remove("is-hidden");
        }
      }

      // Initialize Event Listeners
      function init() {
        applyGuideAppearance();
        renderGuideStep();
        if (!isEmbedded) document.getElementById("guideCloseBtn").focus();
        window.addEventListener("cf-navs:guide:open", function () {
          applyGuideAppearance();
          openGuide(true);
        });

        // Prev / Next / Skip / Close
        document.getElementById("guidePrevBtn").addEventListener("click", function () {
          if (currentStep > 0) {
            currentStep--;
            renderGuideStep();
          }
        });

        document.getElementById("guideNextBtn").addEventListener("click", function () {
          if (currentStep < stepsData.length - 1) {
            currentStep++;
            renderGuideStep();
          } else {
            closeGuide();
          }
        });

        document.getElementById("guideSkipBtn").addEventListener("click", closeGuide);
        document.getElementById("guideCloseBtn").addEventListener("click", closeGuide);

        // Backdrop Click to Close
        document.getElementById("guideBackdrop").addEventListener("click", function (e) {
          if (e.target === this) {
            closeGuide();
          }
        });

        // Step Dots Delegation
        document.getElementById("guideDotsContainer").addEventListener("click", function (e) {
          var btn = e.target.closest("[data-step-idx]");
          if (btn) {
            currentStep = parseInt(btn.getAttribute("data-step-idx"), 10);
            renderGuideStep();
          }
        });

        // Replay Animation Button
        document.getElementById("replayAnimBtn").addEventListener("click", function () {
          renderGuideStep();
        });

        // Language Switcher [ 中文 | EN ]
        document.getElementById("langZhBtn").addEventListener("click", function () {
          currentLang = "zh";
          this.classList.add("active");
          document.getElementById("langEnBtn").classList.remove("active");
          renderGuideStep();
        });

        document.getElementById("langEnBtn").addEventListener("click", function () {
          currentLang = "en";
          this.classList.add("active");
          document.getElementById("langZhBtn").classList.remove("active");
          renderGuideStep();
        });

        // Keyboard Navigation (← / → / Esc / Ctrl+K)
        window.addEventListener("keydown", function (e) {
          var backdrop = document.getElementById("guideBackdrop");
          var isGuideOpen = backdrop && !backdrop.classList.contains("is-hidden");

          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
            if (isEmbedded || !backdrop || isGuideOpen) return;
            e.preventDefault();
            currentStep = 3;
            openGuide(false);
            return;
          }

          if (!isGuideOpen) return;

          if (e.key === "Escape") {
            e.preventDefault();
            closeGuide();
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            if (currentStep < stepsData.length - 1) {
              currentStep++;
              renderGuideStep();
            }
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            if (currentStep > 0) {
              currentStep--;
              renderGuideStep();
            }
          }
        });

        // Touch Swipe Support on Mobile (NFR-02)
        var touchStartX = 0;
        var touchArea = document.getElementById("guideTouchArea");
        touchArea.addEventListener("touchstart", function (e) {
          if (e.touches && e.touches.length === 1) {
            touchStartX = e.touches[0].clientX;
          }
        }, { passive: true });

        touchArea.addEventListener("touchend", function (e) {
          if (!e.changedTouches || e.changedTouches.length === 0) return;
          var dx = e.changedTouches[0].clientX - touchStartX;
          if (Math.abs(dx) > 45) {
            if (dx < 0 && currentStep < stepsData.length - 1) {
              currentStep++;
              renderGuideStep();
            } else if (dx > 0 && currentStep > 0) {
              currentStep--;
              renderGuideStep();
            }
          }
        }, { passive: true });
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
      } else {
        init();
      }
    })();
