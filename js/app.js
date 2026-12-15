/* ==========================================================================
   聖殿古卷塔羅室 — 純 JavaScript 單頁應用核心邏輯
   Zero TypeScript · Zero Framework · Pure DOM + State Machine
   ========================================================================== */

(function () {
  'use strict';

  const DATA = window.TAROT_SANCTUARY_DATA;
  if (!DATA || !Array.isArray(DATA.TAROT_DECK)) {
    console.error('Tarot deck data failed to load.');
    return;
  }

  const DECK = DATA.TAROT_DECK;
  const POSITIONS = DATA.CELTIC_CROSS_POSITIONS;
  const ELEMENTS = DATA.ELEMENT_PROFILES;
  const PAIR_INSIGHTS = DATA.ELEMENT_PAIR_INSIGHTS;
  const CARD_BACK = DATA.CARD_BACK_IMAGE;
  const STORAGE_KEY = 'temple_scroll_tarot_journal_v1';

  const VALID_ROUTES = ['sanctuary', 'celtic-cross', 'elements', 'archive'];

  const state = {
    route: 'sanctuary',
    daily: {
      card: null,
      isReversed: false,
      flipped: false
    },
    celtic: {
      question: '',
      allowReversed: true,
      slots: [], // Array of { position, card, isReversed, revealed }
      selectedPos: null,
      activeTab: 'single', // 'single' | 'synthesis'
      savedCurrent: false
    },
    elements: {
      source: 'celtic', // 'celtic' | 'quad'
      quadCards: [] // 4 cards drawn for Fire, Water, Air, Earth
    },
    archive: {
      suit: 'all',
      element: 'all',
      query: '',
      filteredCards: DECK.slice(),
      modalCardId: null,
      modalReversed: false,
      modalFlipped: true
    },
    journal: []
  };

  /* ==================== 工具函式 ==================== */
  function shuffleDeck(sourceArray) {
    const arr = sourceArray.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = arr[i];
      arr[i] = arr[j];
      arr[j] = temp;
    }
    return arr;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimestamp(isoString) {
    try {
      const d = new Date(isoString);
      return d.toLocaleString('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    } catch (_err) {
      return isoString;
    }
  }

  function getCardById(id) {
    return DECK.find(function (c) {
      return c.id === id;
    }) || null;
  }

  function handleImageFallback(imgEl, labelText) {
    if (!imgEl || imgEl.dataset.fallbackBound) return;
    imgEl.dataset.fallbackBound = '1';
    imgEl.addEventListener('error', function () {
      const parent = imgEl.parentElement;
      if (!parent) return;
      imgEl.style.display = 'none';
      if (!parent.querySelector('.img-fallback-box')) {
        const box = document.createElement('div');
        box.className = 'img-fallback-box';
        box.style.cssText =
          'width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:10px;text-align:center;background:linear-gradient(160deg,#2b241d,#181512);color:#e6dccb;font-family:serif;font-size:0.85rem;';
        box.textContent = labelText || '聖殿塔羅牌面';
        parent.appendChild(box);
      }
    });
  }

  /* ==================== 本地卷宗讀寫 ==================== */
  function loadJournal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function persistJournal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.journal));
    } catch (_err) {
      // 忽略私人無痕模式寫入限制
    }
  }

  /* ==================== SPA 路由控制 ==================== */
  function navigateTo(routeName, pushHash) {
    const target = VALID_ROUTES.indexOf(routeName) !== -1 ? routeName : 'sanctuary';
    state.route = target;

    document.querySelectorAll('.spa-view').forEach(function (viewEl) {
      const isMatch = viewEl.getAttribute('data-view') === target;
      viewEl.hidden = !isMatch;
      viewEl.classList.toggle('is-active', isMatch);
    });

    document.querySelectorAll('[data-nav]').forEach(function (linkEl) {
      const isMatch = linkEl.getAttribute('data-nav') === target;
      linkEl.classList.toggle('is-active', isMatch);
    });

    // 關閉行動端選單
    const drawer = document.getElementById('mobile-nav-drawer');
    const toggleBtn = document.getElementById('mobile-menu-toggle');
    if (drawer && toggleBtn) {
      drawer.hidden = true;
      toggleBtn.setAttribute('aria-expanded', 'false');
    }

    if (pushHash !== false && window.location.hash !== '#' + target) {
      window.location.hash = target;
    }

    if (target === 'elements') {
      renderElementsView();
    } else if (target === 'sanctuary') {
      renderJournal();
    } else if (target === 'celtic-cross') {
      if (typeof window.__resumeGoldDustCanvas === 'function') {
        requestAnimationFrame(window.__resumeGoldDustCanvas);
      }
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function syncRouteFromHash() {
    const hash = (window.location.hash || '').replace('#', '').trim();
    const route = VALID_ROUTES.indexOf(hash) !== -1 ? hash : 'sanctuary';
    navigateTo(route, false);
  }

  /* ==================== 今日神諭單張指引 ==================== */
  function drawDailyOracle() {
    const allowRevEl = document.getElementById('daily-allow-reversed');
    const allowRev = allowRevEl ? allowRevEl.checked : true;
    const picked = shuffleDeck(DECK)[0];
    const isRev = allowRev ? Math.random() < 0.35 : false;

    state.daily.card = picked;
    state.daily.isReversed = isRev;
    state.daily.flipped = true;

    renderDailyOracle();
  }

  function renderDailyOracle() {
    const flipCard = document.getElementById('daily-card-trigger');
    const frontFace = document.getElementById('daily-card-front');
    const frontImg = document.getElementById('daily-card-img');
    const statusText = document.getElementById('daily-card-status');
    const emptyState = document.getElementById('daily-empty-state');
    const revealedBox = document.getElementById('daily-revealed-content');

    if (!state.daily.card || !state.daily.flipped) {
      flipCard.classList.remove('is-flipped');
      emptyState.hidden = false;
      revealedBox.hidden = true;
      statusText.textContent = '點擊牌背或上方按鈕抽取今日指引';
      return;
    }

    const card = state.daily.card;
    const isRev = state.daily.isReversed;

    frontImg.src = card.image;
    frontImg.alt = card.nameZh + '（' + card.nameEn + '）';
    handleImageFallback(frontImg, card.nameZh);
    frontFace.classList.toggle('is-reversed', isRev);
    flipCard.classList.add('is-flipped');

    const orientationLabel = isRev ? '逆位' : '正位';
    statusText.textContent = card.numeral + ' · ' + card.nameZh + ' · ' + orientationLabel;

    document.getElementById('daily-meta-line').textContent =
      card.suitZh + ' · ' + card.astrology + ' · ' + orientationLabel;
    document.getElementById('daily-card-title').textContent =
      card.numeral + '. ' + card.nameZh + '（' + card.nameEn + '）';

    const keywords = isRev ? card.keywordsReversed : card.keywordsUpright;
    document.getElementById('daily-keywords-line').textContent = keywords.join(' · ');
    document.getElementById('daily-meaning-text').textContent = isRev
      ? card.reversedMeaning
      : card.uprightMeaning;
    document.getElementById('daily-symbolism-text').textContent = card.symbolism;

    emptyState.hidden = true;
    revealedBox.hidden = false;
  }

  /* ==================== 凱爾特十字十牌陣 ==================== */
  function initPositionDirectory() {
    const dirEl = document.getElementById('position-directory');
    if (!dirEl) return;
    dirEl.innerHTML = POSITIONS.map(function (pos) {
      return (
        '<button type="button" class="pos-dir-btn" data-dir-pos="' +
        pos.index +
        '">' +
        escapeHtml(pos.code + ' · ' + pos.title) +
        '</button>'
      );
    }).join('');
  }

  function startCelticReading() {
    const qInput = document.getElementById('celtic-question-input');
    const allowRevEl = document.getElementById('celtic-allow-reversed');
    const allowRev = allowRevEl ? allowRevEl.checked : true;
    const shuffled = shuffleDeck(DECK).slice(0, 10);

    state.celtic.question = qInput ? qInput.value.trim() : '';
    state.celtic.allowReversed = allowRev;
    state.celtic.slots = POSITIONS.map(function (pos, idx) {
      return {
        position: pos,
        card: shuffled[idx],
        isReversed: allowRev ? Math.random() < 0.33 : false,
        revealed: false
      };
    });
    state.celtic.selectedPos = null;
    state.celtic.activeTab = 'single';
    state.celtic.savedCurrent = false;

    renderCelticBoard({ forceRebuild: true });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function resetCelticReading() {
    state.celtic.slots = [];
    state.celtic.selectedPos = null;
    state.celtic.activeTab = 'single';
    state.celtic.savedCurrent = false;

    renderCelticBoard({ forceRebuild: true });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function revealNextSlot() {
    const nextUnrevealed = state.celtic.slots.find(function (s) {
      return !s.revealed;
    });
    if (!nextUnrevealed) return;
    nextUnrevealed.revealed = true;
    state.celtic.selectedPos = nextUnrevealed.position.index;
    renderCelticBoard({ justRevealedPositions: [nextUnrevealed.position.index] });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function revealAllSlots() {
    if (!state.celtic.slots.length) return;
    const newlyRevealed = [];
    state.celtic.slots.forEach(function (s) {
      if (!s.revealed) {
        s.revealed = true;
        newlyRevealed.push(s.position.index);
      }
    });
    if (!state.celtic.selectedPos) {
      state.celtic.selectedPos = 1;
    }
    renderCelticBoard({ justRevealedPositions: newlyRevealed, stagger: true });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function handleSlotClick(posIndex) {
    if (!state.celtic.slots.length) return;
    const slot = state.celtic.slots.find(function (s) {
      return s.position.index === posIndex;
    });
    if (!slot) return;

    const newlyRevealed = [];
    if (!slot.revealed) {
      slot.revealed = true;
      newlyRevealed.push(posIndex);
    }
    state.celtic.selectedPos = posIndex;
    state.celtic.activeTab = 'single';
    renderCelticBoard({ justRevealedPositions: newlyRevealed });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function syncCelticButtons() {
    const hasSlots = state.celtic.slots.length === 10;
    const revealedCount = state.celtic.slots.filter(function (s) {
      return s.revealed;
    }).length;

    const revealNextBtn = document.getElementById('reveal-next-btn');
    const revealAllBtn = document.getElementById('reveal-all-btn');
    const saveBtn = document.getElementById('save-reading-btn');
    const resetBtn = document.getElementById('reset-celtic-btn');
    const progressEl = document.getElementById('celtic-progress-text');

    revealNextBtn.disabled = !hasSlots || revealedCount >= 10;
    revealAllBtn.disabled = !hasSlots || revealedCount >= 10;
    saveBtn.disabled = !hasSlots || revealedCount === 0 || state.celtic.savedCurrent;
    saveBtn.textContent = state.celtic.savedCurrent ? '已保存至卷宗' : '保存此卷';
    resetBtn.disabled = !hasSlots;

    if (!hasSlots) {
      progressEl.textContent = '尚未抽牌 · 請點擊「洗牌並抽十張」展開牌陣';
    } else if (revealedCount < 10) {
      progressEl.textContent = '已抽取 10 張 · 已翻開 ' + revealedCount + ' / 10 張';
    } else {
      progressEl.textContent = '10 / 10 牌面已全數啟封 · 點擊任一牌位或切換「全盤古卷綜論」';
    }
  }

  function renderCelticBoard(options) {
    const opts = options || {};
    const justRevealed = Array.isArray(opts.justRevealedPositions) ? opts.justRevealedPositions : [];
    const stagger = !!opts.stagger;

    POSITIONS.forEach(function (pos) {
      const container = document.querySelector('.slot-pos-' + pos.index);
      if (!container) return;

      const slot = state.celtic.slots.find(function (s) {
        return s.position.index === pos.index;
      });

      if (!slot) {
        container.innerHTML =
          '<button type="button" class="slot-card-btn" disabled aria-label="' +
          escapeHtml(pos.code + ' ' + pos.title + '（尚未抽牌）') +
          '">' +
          '<div class="slot-empty-placeholder">' +
          escapeHtml(pos.code) +
          '</div>' +
          '</button>' +
          '<span class="slot-label"><strong>' +
          escapeHtml(pos.code) +
          '</strong> ' +
          escapeHtml(pos.title) +
          '</span>';
        return;
      }

      const existingBtn = container.querySelector('[data-slot-trigger]');
      const isSelected = state.celtic.selectedPos === pos.index;
      const statusMeta = slot.revealed
        ? slot.card.nameZh + ' · ' + (slot.isReversed ? '逆位' : '正位')
        : pos.title;
      const ariaLabel = pos.code + ' ' + pos.title + ' — ' + statusMeta;

      if (opts.forceRebuild || !existingBtn) {
        container.innerHTML =
          '<button type="button" class="slot-card-btn" data-slot-trigger="' +
          pos.index +
          '" aria-label="' +
          escapeHtml(ariaLabel) +
          '">' +
          '  <span class="slot-flip-inner">' +
          '    <span class="slot-face slot-face-back">' +
          '      <img src="' +
          escapeHtml(CARD_BACK) +
          '" alt="' +
          escapeHtml(pos.title + '（未翻開牌背）') +
          '" referrerpolicy="no-referrer" />' +
          '    </span>' +
          '    <span class="slot-face slot-face-front ' +
          (slot.isReversed ? 'is-reversed' : '') +
          '">' +
          '      <img src="' +
          escapeHtml(slot.card.image) +
          '" alt="' +
          escapeHtml(pos.title + '：' + slot.card.nameZh + (slot.isReversed ? '（逆位）' : '（正位）')) +
          '" referrerpolicy="no-referrer" />' +
          '      <span class="gold-foil-sheen" aria-hidden="true"></span>' +
          '    </span>' +
          '  </span>' +
          '</button>' +
          '<span class="slot-label"><strong>' +
          escapeHtml(pos.code) +
          '</strong> ' +
          escapeHtml(statusMeta) +
          '</span>';

        const imgs = container.querySelectorAll('img');
        if (imgs[0]) handleImageFallback(imgs[0], pos.code);
        if (imgs[1]) handleImageFallback(imgs[1], slot.card.nameZh);
      }

      const cardBtn = container.querySelector('[data-slot-trigger]');
      const labelEl = container.querySelector('.slot-label');
      if (!cardBtn) return;

      cardBtn.setAttribute('aria-label', ariaLabel);
      cardBtn.classList.toggle('is-selected', isSelected);

      if (justRevealed.indexOf(pos.index) !== -1) {
        const orderIndex = justRevealed.indexOf(pos.index);
        cardBtn.style.setProperty('--flip-delay', stagger ? orderIndex * 45 + 'ms' : '0ms');
        cardBtn.classList.remove('is-just-revealed');
        void cardBtn.offsetWidth;
        cardBtn.classList.add('is-revealed');
        if (!stagger) {
          cardBtn.classList.add('is-just-revealed');
          setTimeout(function () {
            cardBtn.classList.remove('is-just-revealed');
          }, 680);
        }
      } else {
        cardBtn.style.setProperty('--flip-delay', '0ms');
        cardBtn.classList.toggle('is-revealed', !!slot.revealed);
      }

      if (labelEl) {
        labelEl.innerHTML = '<strong>' + escapeHtml(pos.code) + '</strong> ' + escapeHtml(statusMeta);
      }
    });
  }

  function switchScrollTab(tabName) {
    state.celtic.activeTab = tabName;
    const singleBtn = document.getElementById('tab-btn-single');
    const synthBtn = document.getElementById('tab-btn-synthesis');
    const singlePanel = document.getElementById('scroll-panel-single');
    const synthPanel = document.getElementById('scroll-panel-synthesis');

    const isSingle = tabName === 'single';
    singleBtn.classList.toggle('is-active', isSingle);
    singleBtn.setAttribute('aria-selected', isSingle ? 'true' : 'false');
    synthBtn.classList.toggle('is-active', !isSingle);
    synthBtn.setAttribute('aria-selected', !isSingle ? 'true' : 'false');

    singlePanel.hidden = !isSingle;
    synthPanel.hidden = isSingle;
  }

  function renderCelticScrollPanel() {
    switchScrollTab(state.celtic.activeTab);

    const emptyBox = document.getElementById('single-slot-empty');
    const detailBox = document.getElementById('single-slot-detail');

    const selectedSlot = state.celtic.slots.find(function (s) {
      return s.position.index === state.celtic.selectedPos && s.revealed;
    });

    if (!selectedSlot) {
      emptyBox.hidden = false;
      detailBox.hidden = true;
    } else {
      emptyBox.hidden = true;
      detailBox.hidden = false;
      const card = selectedSlot.card;
      const pos = selectedSlot.position;
      const isRev = selectedSlot.isReversed;
      const orientText = isRev ? '逆位' : '正位';
      const keywords = isRev ? card.keywordsReversed : card.keywordsUpright;
      const meaning = isRev ? card.reversedMeaning : card.uprightMeaning;
      const contextual = pos.contextualGuide(card, isRev);

      detailBox.innerHTML =
        '<div class="detail-header-grid">' +
        '  <div class="detail-thumb-frame ' +
        (isRev ? 'is-reversed' : '') +
        '">' +
        '    <img src="' +
        escapeHtml(card.image) +
        '" alt="' +
        escapeHtml(card.nameZh) +
        '" referrerpolicy="no-referrer" />' +
        '  </div>' +
        '  <div>' +
        '    <p class="meta-line">' +
        escapeHtml(pos.code + ' · ' + pos.title + ' · ' + pos.subtitle) +
        '</p>' +
        '    <h3 class="reading-card-title">' +
        escapeHtml(card.numeral + '. ' + card.nameZh) +
        ' <span class="orientation-marker ' +
        (isRev ? '' : 'is-upright') +
        '">' +
        orientText +
        '</span></h3>' +
        '    <p class="meta-line">' +
        escapeHtml(card.nameEn + ' · ' + card.suitZh + ' · ' + card.astrology) +
        '</p>' +
        '    <p class="keywords-line">' +
        escapeHtml(keywords.join(' · ')) +
        '</p>' +
        '  </div>' +
        '</div>' +
        '<div class="prose-block">' +
        '  <h4>牌位職司</h4>' +
        '  <p>' +
        escapeHtml(pos.roleSummary) +
        '</p>' +
        '</div>' +
        '<div class="prose-block">' +
        '  <h4>牌面' +
        orientText +
        '釋義</h4>' +
        '  <p>' +
        escapeHtml(meaning) +
        '</p>' +
        '</div>' +
        '<div class="prose-block">' +
        '  <h4>牌位交互詮釋</h4>' +
        '  <p>' +
        escapeHtml(contextual) +
        '</p>' +
        '</div>' +
        '<div class="prose-block">' +
        '  <h4>1909 象徵細節</h4>' +
        '  <p>' +
        escapeHtml(card.symbolism) +
        '</p>' +
        '</div>' +
        '<div class="daily-panel-actions">' +
        '  <button type="button" class="btn-secondary btn-sm" data-inspect-card="' +
        escapeHtml(card.id) +
        '">檢視完整典藏紀錄</button>' +
        '  <button type="button" class="btn-secondary btn-sm" id="jump-to-elements-from-scroll">查看四元素能量圖譜</button>' +
        '</div>';

      const thumbImg = detailBox.querySelector('img');
      handleImageFallback(thumbImg, card.nameZh);
      detailBox.classList.remove('is-entering');
      void detailBox.offsetWidth;
      detailBox.classList.add('is-entering');
    }

    renderHolisticSynthesis();
  }

  function renderHolisticSynthesis() {
    const synthEl = document.getElementById('synthesis-content');
    if (!synthEl) return;

    const revealed = state.celtic.slots.filter(function (s) {
      return s.revealed;
    });

    if (revealed.length === 0) {
      synthEl.innerHTML =
        '<div class="empty-scroll-state">' +
        '<h3>尚未翻開足夠牌面</h3>' +
        '<p>請先於左側凱爾特十字牌桌翻開牌面（建議翻開全部 10 張），此處將自動彙整大阿爾克那比重、核心十字張力與四元素動力總結。</p>' +
        '</div>';
      return;
    }

    const majorCount = revealed.filter(function (s) {
      return s.card.arcana === 'major';
    }).length;
    const revCount = revealed.filter(function (s) {
      return s.isReversed;
    }).length;
    const uprightCount = revealed.length - revCount;

    const getSlot = function (idx) {
      return state.celtic.slots.find(function (s) {
        return s.position.index === idx && s.revealed;
      });
    };

    const s1 = getSlot(1);
    const s2 = getSlot(2);
    const s3 = getSlot(3);
    const s5 = getSlot(5);
    const s10 = getSlot(10);

    let destinyNote = '';
    if (majorCount >= 5) {
      destinyNote =
        '本次牌陣出現高達 ' +
        majorCount +
        ' 張大阿爾克那，顯示這件事並非日常瑣事，而是牽動深層價值觀轉換與生命週期的關鍵課題，外在因緣推力較強。';
    } else if (majorCount >= 3) {
      destinyNote =
        '共有 ' +
        majorCount +
        ' 張大阿爾克那坐落於牌陣之中，代表大環境的轉折與個人的日常選擇正交織並行。';
    } else {
      destinyNote =
        '牌陣以小阿爾克那為主（大阿爾克那 ' +
        majorCount +
        ' 張），意味著局勢的主導權高度掌握在您日常具體的態度調整與實際行動之中。';
    }

    let flowNote = '';
    if (revCount > uprightCount) {
      flowNote =
        '逆位牌佔比較高（' +
        revCount +
        ' 張逆位 / ' +
        uprightCount +
        ' 張正位），反映能量目前多向內收束、沉澱或存在尚未言明的猶豫。這不是壞兆頭，而是提醒先清理內在阻塞再向外推動。';
    } else {
      flowNote =
        '正位牌佔多數（' +
        uprightCount +
        ' 張正位 / ' +
        revCount +
        ' 張逆位），整體能量流動清晰外顯，只要順著核心方向穩健踏實前進即可見到實質回應。';
    }

    let crossAxisText = '請同時翻開位置 I 與位置 II 以觀察核心十字的互動張力。';
    if (s1 && s2) {
      crossAxisText =
        '核心位置 I「' +
        s1.card.nameZh +
        (s1.isReversed ? '（逆位）' : '（正位）') +
        '」所代表的「' +
        s1.card.elementZh +
        '元素」現況，正面臨位置 II「' +
        s2.card.nameZh +
        (s2.isReversed ? '（逆位）' : '（正位）') +
        '」的「' +
        s2.card.elementZh +
        '元素」交會考驗。兩者的結合要求您在保持核心立場之餘，也能吸收橫亙牌帶來的提醒。';
    }

    let verticalAxisText = '翻開位置 III（潛意識根基）與位置 V（顯意識目標）後，可檢視內在動機與理性期許是否一致。';
    if (s3 && s5) {
      verticalAxisText =
        '深層根基「' +
        s3.card.nameZh +
        '」與顯意識理想「' +
        s5.card.nameZh +
        '」構成縱向軸線：' +
        (s3.card.element === s5.card.element
          ? '兩者同屬「' + s3.card.elementZh + '元素」，代表潛在直覺與理性目標方向高度一致。'
          : '潛在動力屬於「' +
            s3.card.elementZh +
            '元素」，而外顯期待偏向「' +
            s5.card.elementZh +
            '元素」，需要在理想願景與真實安全感之間搭起橋樑。');
    }

    let outcomeText = '翻開位置 X「最終總結」以完整收束整組凱爾特十字因果走向。';
    if (s10) {
      outcomeText =
        '最終總結落在「' +
        s10.card.nameZh +
        (s10.isReversed ? '（逆位）' : '（正位）') +
        '」：' +
        (s10.isReversed ? s10.card.reversedMeaning : s10.card.uprightMeaning);
    }

    const qBlock = state.celtic.question
      ? '<div class="synthesis-block"><h4>本次探詢核心課題</h4><p>「' +
        escapeHtml(state.celtic.question) +
        '」</p></div>'
      : '';

    synthEl.innerHTML =
      '<div class="synthesis-metrics">' +
      '  <div><span class="synth-stat-label">大阿爾克那</span><span class="synth-stat-val tabular-nums">' +
      majorCount +
      ' / ' +
      revealed.length +
      '</span></div>' +
      '  <div><span class="synth-stat-label">正位流動</span><span class="synth-stat-val tabular-nums">' +
      uprightCount +
      ' 張</span></div>' +
      '  <div><span class="synth-stat-label">逆位內省</span><span class="synth-stat-val tabular-nums">' +
      revCount +
      ' 張</span></div>' +
      '</div>' +
      qBlock +
      '<div class="synthesis-block"><h4>靈魂層次與能量流向</h4><p>' +
      escapeHtml(destinyNote + ' ' + flowNote) +
      '</p></div>' +
      '<div class="synthesis-block"><h4>核心十字張力（位置 I × II）</h4><p>' +
      escapeHtml(crossAxisText) +
      '</p></div>' +
      '<div class="synthesis-block"><h4>意識與潛意識對位（位置 V × III）</h4><p>' +
      escapeHtml(verticalAxisText) +
      '</p></div>' +
      '<div class="synthesis-block"><h4>古卷最終歸趨（位置 X）</h4><p>' +
      escapeHtml(outcomeText) +
      '</p></div>' +
      '<div class="daily-panel-actions">' +
      '  <button type="button" class="btn-primary btn-sm" id="synth-to-elements-btn">深入四元素靈性能量圖譜</button>' +
      '</div>';
  }

  /* ==================== 占卜卷宗保存與重載 ==================== */
  function saveCurrentCelticToJournal() {
    if (!state.celtic.slots.length || state.celtic.savedCurrent) return;

    const record = {
      id: 'reading-' + Date.now(),
      createdAt: new Date().toISOString(),
      question: state.celtic.question || '未命名生命課題占卜',
      slots: state.celtic.slots.map(function (s) {
        return {
          pos: s.position.index,
          cardId: s.card.id,
          isReversed: s.isReversed,
          revealed: s.revealed
        };
      })
    };

    state.journal.unshift(record);
    if (state.journal.length > 24) {
      state.journal = state.journal.slice(0, 24);
    }
    state.celtic.savedCurrent = true;
    persistJournal();
    syncCelticButtons();
    renderJournal();
  }

  function loadJournalRecord(recordId) {
    const rec = state.journal.find(function (r) {
      return r.id === recordId;
    });
    if (!rec) return;

    const qInput = document.getElementById('celtic-question-input');
    if (qInput) qInput.value = rec.question;

    state.celtic.question = rec.question;
    state.celtic.slots = rec.slots
      .map(function (item) {
        const pos = POSITIONS.find(function (p) {
          return p.index === item.pos;
        });
        const card = getCardById(item.cardId);
        if (!pos || !card) return null;
        return {
          position: pos,
          card: card,
          isReversed: !!item.isReversed,
          revealed: true
        };
      })
      .filter(Boolean);

    state.celtic.selectedPos = 1;
    state.celtic.activeTab = 'synthesis';
    state.celtic.savedCurrent = true;

    navigateTo('celtic-cross');
    renderCelticBoard({ forceRebuild: true });
    renderCelticScrollPanel();
    syncCelticButtons();
  }

  function deleteJournalRecord(recordId) {
    state.journal = state.journal.filter(function (r) {
      return r.id !== recordId;
    });
    persistJournal();
    renderJournal();
  }

  function renderJournal() {
    const countEl = document.getElementById('sanctuary-saved-count');
    const listEl = document.getElementById('journal-list');
    const clearBtn = document.getElementById('clear-journal-btn');

    if (countEl) {
      countEl.textContent = state.journal.length + ' 卷已存檔';
    }
    if (!listEl) return;

    if (clearBtn) {
      clearBtn.hidden = state.journal.length === 0;
    }

    if (state.journal.length === 0) {
      listEl.innerHTML =
        '<div class="journal-empty">' +
        '尚無已存檔的凱爾特十字占卜卷宗。當您在凱爾特十字頁面抽取牌陣並點擊「保存此卷」後，紀錄會保存於您的瀏覽器本機中以便日後回顧。' +
        '</div>';
      return;
    }

    listEl.innerHTML = state.journal
      .map(function (rec) {
        const coreSlot = rec.slots.find(function (s) {
          return s.pos === 1;
        });
        const outcomeSlot = rec.slots.find(function (s) {
          return s.pos === 10;
        });
        const coreCard = coreSlot ? getCardById(coreSlot.cardId) : null;
        const outcomeCard = outcomeSlot ? getCardById(outcomeSlot.cardId) : null;

        const summaryLine =
          (coreCard ? '核心：' + coreCard.nameZh : '') +
          (coreCard && outcomeCard ? ' · ' : '') +
          (outcomeCard ? '結果：' + outcomeCard.nameZh : '');

        return (
          '<article class="journal-card">' +
          '  <div>' +
          '    <p class="meta-line tabular-nums">' +
          escapeHtml(formatTimestamp(rec.createdAt)) +
          '</p>' +
          '    <h3 class="journal-card-title">' +
          escapeHtml(rec.question) +
          '</h3>' +
          '    <p class="meta-line">' +
          escapeHtml(summaryLine) +
          '</p>' +
          '  </div>' +
          '  <div class="journal-card-actions">' +
          '    <button type="button" class="btn-secondary btn-sm" data-load-journal="' +
          escapeHtml(rec.id) +
          '">重開此卷</button>' +
          '    <button type="button" class="btn-ghost btn-sm" data-delete-journal="' +
          escapeHtml(rec.id) +
          '">刪除</button>' +
          '  </div>' +
          '</article>'
        );
      })
      .join('');
  }

  /* ==================== 四元素靈性能量分析 ==================== */
  function drawQuadElementsSpread() {
    const shuffled = shuffleDeck(DECK).slice(0, 4);
    const keys = ['fire', 'water', 'air', 'earth'];
    state.elements.quadCards = keys.map(function (elKey, idx) {
      return {
        slotElement: elKey,
        card: shuffled[idx],
        isReversed: Math.random() < 0.3
      };
    });
    state.elements.source = 'quad';
    renderElementsView();
  }

  function computeElementScores() {
    const scores = { fire: 0, water: 0, air: 0, earth: 0 };
    const counts = { fire: 0, water: 0, air: 0, earth: 0 };
    let majorCount = 0;
    let totalCards = 0;
    let sourceDesc = '分析來源：尚未建立凱爾特十字牌陣（顯示基準平衡示範）';

    if (state.elements.source === 'quad' && state.elements.quadCards.length === 4) {
      sourceDesc = '分析來源：四元素專屬牌陣（火・水・風・土靈魂校準）';
      state.elements.quadCards.forEach(function (item) {
        totalCards += 1;
        if (item.card.arcana === 'major') majorCount += 1;
        const el = item.card.element;
        counts[el] += 1;
        // 抽到的牌本身元素權重 1.5 + 對應宮位基礎共鳴 0.5
        scores[el] += item.isReversed ? 1.1 : 1.5;
        scores[item.slotElement] += 0.5;
      });
    } else {
      const revealed = state.celtic.slots.filter(function (s) {
        return s.revealed;
      });
      if (revealed.length > 0) {
        sourceDesc = '分析來源：當前凱爾特十字牌陣（已翻開 ' + revealed.length + ' 張）';
        revealed.forEach(function (slot) {
          totalCards += 1;
          if (slot.card.arcana === 'major') majorCount += 1;
          const el = slot.card.element;
          counts[el] += 1;
          let weight = 1.0;
          if (slot.position.index === 1 || slot.position.index === 10) {
            weight = 1.45;
          }
          if (slot.card.arcana === 'major') {
            weight *= 1.25;
          }
          if (slot.isReversed) {
            weight *= 0.85;
          }
          scores[el] += weight;
        });
      } else {
        // 基準平衡示範
        scores.fire = 25;
        scores.water = 25;
        scores.air = 25;
        scores.earth = 25;
      }
    }

    const totalScore = scores.fire + scores.water + scores.air + scores.earth || 1;
    const pct = {
      fire: Math.round((scores.fire / totalScore) * 100),
      water: Math.round((scores.water / totalScore) * 100),
      air: Math.round((scores.air / totalScore) * 100),
      earth: 0
    };
    pct.earth = Math.max(0, 100 - pct.fire - pct.water - pct.air);

    return {
      scores: scores,
      counts: counts,
      pct: pct,
      totalCards: totalCards,
      majorCount: majorCount,
      sourceDesc: sourceDesc
    };
  }

  function renderElementsRadarSvg(pct) {
    const wrap = document.getElementById('elements-radar-wrap');
    if (!wrap) return;

    const cx = 200;
    const cy = 200;
    const maxR = 132;
    const scale = function (val) {
      return Math.max(22, Math.min(maxR, (val / 55) * maxR));
    };

    // 上：火 (0,-1) · 右：風 (1,0) · 下：土 (0,1) · 左：水 (-1,0)
    const rFire = scale(pct.fire);
    const rAir = scale(pct.air);
    const rEarth = scale(pct.earth);
    const rWater = scale(pct.water);

    const pFire = [cx, cy - rFire];
    const pAir = [cx + rAir, cy];
    const pEarth = [cx, cy + rEarth];
    const pWater = [cx - rWater, cy];

    const polyPoints = [pFire, pAir, pEarth, pWater]
      .map(function (pt) {
        return pt[0].toFixed(1) + ',' + pt[1].toFixed(1);
      })
      .join(' ');

    wrap.innerHTML =
      '<svg viewBox="0 0 400 400" width="100%" height="100%" role="img" aria-label="火水風土四元素能量分佈菱形圖">' +
      '  <circle cx="200" cy="200" r="132" fill="rgba(251,248,242,0.72)" stroke="rgba(33,28,24,0.2)" stroke-width="1"/>' +
      '  <circle cx="200" cy="200" r="88" fill="none" stroke="rgba(33,28,24,0.14)" stroke-dasharray="4 4"/>' +
      '  <circle cx="200" cy="200" r="44" fill="none" stroke="rgba(33,28,24,0.12)"/>' +
      '  <line x1="200" y1="54" x2="200" y2="346" stroke="rgba(33,28,24,0.22)" stroke-width="1"/>' +
      '  <line x1="54" y1="200" x2="346" y2="200" stroke="rgba(33,28,24,0.22)" stroke-width="1"/>' +
      '  <polygon points="' +
      polyPoints +
      '" fill="rgba(153,107,47,0.24)" stroke="#8b261d" stroke-width="2.2"/>' +
      '  <circle cx="' +
      pFire[0] +
      '" cy="' +
      pFire[1] +
      '" r="5.5" fill="#a84323" stroke="#fbf8f2" stroke-width="1.5"/>' +
      '  <circle cx="' +
      pAir[0] +
      '" cy="' +
      pAir[1] +
      '" r="5.5" fill="#505b66" stroke="#fbf8f2" stroke-width="1.5"/>' +
      '  <circle cx="' +
      pEarth[0] +
      '" cy="' +
      pEarth[1] +
      '" r="5.5" fill="#3f623e" stroke="#fbf8f2" stroke-width="1.5"/>' +
      '  <circle cx="' +
      pWater[0] +
      '" cy="' +
      pWater[1] +
      '" r="5.5" fill="#275a78" stroke="#fbf8f2" stroke-width="1.5"/>' +
      '  <text x="200" y="34" text-anchor="middle" fill="#a84323" font-size="14" font-weight="700">火 · 權杖 ' +
      pct.fire +
      '%</text>' +
      '  <text x="364" y="204" text-anchor="end" fill="#505b66" font-size="14" font-weight="700">風 · 寶劍 ' +
      pct.air +
      '%</text>' +
      '  <text x="200" y="378" text-anchor="middle" fill="#3f623e" font-size="14" font-weight="700">土 · 錢幣 ' +
      pct.earth +
      '%</text>' +
      '  <text x="36" y="204" text-anchor="start" fill="#275a78" font-size="14" font-weight="700">水 · 聖杯 ' +
      pct.water +
      '%</text>' +
      '</svg>';
  }

  function renderElementsView() {
    document.querySelectorAll('[data-element-source]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-element-source') === state.elements.source);
    });

    const data = computeElementScores();
    document.getElementById('elements-source-label').textContent = data.sourceDesc;

    renderElementsRadarSvg(data.pct);

    // 四元素專屬抽牌條
    const quadStrip = document.getElementById('quad-cards-strip');
    if (state.elements.source === 'quad' && state.elements.quadCards.length === 4) {
      quadStrip.hidden = false;
      quadStrip.innerHTML = state.elements.quadCards
        .map(function (item) {
          const elProfile = ELEMENTS[item.slotElement];
          return (
            '<button type="button" class="quad-mini-card" data-inspect-card="' +
            escapeHtml(item.card.id) +
            '">' +
            '  <img src="' +
            escapeHtml(item.card.image) +
            '" alt="' +
            escapeHtml(item.card.nameZh) +
            '" referrerpolicy="no-referrer" />' +
            '  <span>' +
            escapeHtml(elProfile.shortZh + '位 · ' + item.card.nameZh + (item.isReversed ? '（逆）' : '')) +
            '</span>' +
            '</button>'
          );
        })
        .join('');
    } else {
      quadStrip.hidden = true;
      quadStrip.innerHTML = '';
    }

    // 4 張定量卡片
    const statsGrid = document.getElementById('elements-stats-grid');
    const order = ['fire', 'water', 'air', 'earth'];
    statsGrid.innerHTML = order
      .map(function (key) {
        const el = ELEMENTS[key];
        const percent = data.pct[key];
        const count = data.counts[key];
        const countStr = data.totalCards > 0 ? count + ' 張 · ' : '';
        return (
          '<article class="element-stat-card">' +
          '  <div class="element-stat-top">' +
          '    <span class="element-stat-name" style="color:' +
          el.colorHex +
          '">' +
          escapeHtml(el.symbol + ' ' + el.nameZh) +
          '</span>' +
          '    <span class="element-stat-pct tabular-nums">' +
          escapeHtml(countStr + percent + '%') +
          '</span>' +
          '  </div>' +
          '  <div class="element-bar-track">' +
          '    <div class="element-bar-fill" style="width:' +
          percent +
          '%;background-color:' +
          el.colorHex +
          '"></div>' +
          '  </div>' +
          '  <p class="element-stat-desc">' +
          escapeHtml(el.qualities) +
          '</p>' +
          '</article>'
        );
      })
      .join('');

    // 煉金平衡診斷
    const diagBox = document.getElementById('alchemy-diagnosis-box');
    if (data.totalCards === 0) {
      diagBox.innerHTML =
        '<h3>聖殿元素診斷指南</h3>' +
        '<p>目前尚無已翻開的占卜牌陣，星盤正顯示四元素 25% 均勻平衡基準。請點擊右上方「抽取四元素牌陣」立即進行靈性能量掃描，或前往「凱爾特十字」抽牌並翻開牌面後返回檢視。</p>';
      return;
    }

    const sortedKeys = order.slice().sort(function (a, b) {
      return data.pct[b] - data.pct[a];
    });
    const top1 = sortedKeys[0];
    const top2 = sortedKeys[1];
    const lowest = sortedKeys[3];

    const pairKey1 = top1 + '+' + top2;
    const pairKey2 = top2 + '+' + top1;
    const pairInsight = PAIR_INSIGHTS[pairKey1] || PAIR_INSIGHTS[pairKey2] || '';

    const dominantAdvice =
      data.pct[top1] >= 38 ? ELEMENTS[top1].excessAdvice : ELEMENTS[top1].balancedAdvice;
    const shadowAdvice =
      data.pct[lowest] <= 15
        ? ELEMENTS[lowest].lackingAdvice
        : '各元素之間並無明顯斷層，保持當前覺察與節奏即可維持動態和諧。';

    const aetherRatio = Math.round((data.majorCount / data.totalCards) * 100);

    diagBox.innerHTML =
      '<h3>煉金平衡診斷與靈性處方</h3>' +
      '<div class="synthesis-block">' +
      '  <h4>主導能量：' +
      escapeHtml(ELEMENTS[top1].nameZh + '（' + data.pct[top1] + '%）') +
      '</h4>' +
      '  <p>' +
      escapeHtml(dominantAdvice) +
      '</p>' +
      '</div>' +
      '<div class="synthesis-block">' +
      '  <h4>潛在匱乏 / 補足點：' +
      escapeHtml(ELEMENTS[lowest].nameZh + '（' + data.pct[lowest] + '%）') +
      '</h4>' +
      '  <p>' +
      escapeHtml(shadowAdvice) +
      '</p>' +
      '</div>' +
      '<div class="synthesis-block">' +
      '  <h4>雙元素煉金交互效應</h4>' +
      '  <p>' +
      escapeHtml(pairInsight) +
      '</p>' +
      '</div>' +
      '<div class="synthesis-block">' +
      '  <h4>乙太 / 靈性大牌比重（' +
      aetherRatio +
      '%）</h4>' +
      '  <p>' +
      escapeHtml(
        aetherRatio >= 40
          ? '高比重的大阿爾克那意味著靈魂正處於超越日常瑣碎、由深層命運課題主導的校準時期。'
          : '日常實踐元素佔主導地位，您擁有極高的自由意志可以透過具體生活選擇改變局勢走向。'
      ) +
      '</p>' +
      '</div>';
  }

  /* ==================== 七十八卷偉特典藏 ==================== */
  function filterArchiveDeck() {
    const suit = state.archive.suit;
    const el = state.archive.element;
    const q = state.archive.query.trim().toLowerCase();

    state.archive.filteredCards = DECK.filter(function (card) {
      if (suit !== 'all' && card.suit !== suit) return false;
      if (el !== 'all' && card.element !== el) return false;
      if (q) {
        const haystack = [
          card.nameZh,
          card.nameEn,
          card.suitZh,
          card.elementZh,
          card.astrology,
          card.symbolism,
          card.keywordsUpright.join(' '),
          card.keywordsReversed.join(' ')
        ]
          .join(' ')
          .toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
      }
      return true;
    });

    renderArchiveGrid();
  }

  function renderArchiveGrid() {
    const grid = document.getElementById('archive-grid');
    const countEl = document.getElementById('archive-result-count');
    if (!grid || !countEl) return;

    const cards = state.archive.filteredCards;
    countEl.textContent = '顯示 ' + cards.length + ' / 78 張偉特經典牌';

    if (cards.length === 0) {
      grid.innerHTML =
        '<div class="journal-empty" style="grid-column:1/-1">找不到符合篩選條件的牌面，請嘗試清除搜尋關鍵字或切換牌組分類。</div>';
      return;
    }

    grid.innerHTML = cards
      .map(function (card) {
        return (
          '<button type="button" class="archive-card" data-inspect-card="' +
          escapeHtml(card.id) +
          '">' +
          '  <div class="archive-card-media">' +
          '    <img src="' +
          escapeHtml(card.image) +
          '" alt="' +
          escapeHtml(card.nameZh + '（' + card.nameEn + '）') +
          '" loading="lazy" referrerpolicy="no-referrer" />' +
          '    <span class="gold-foil-sheen" aria-hidden="true"></span>' +
          '  </div>' +
          '  <h3 class="archive-card-title">' +
          escapeHtml(card.numeral + '. ' + card.nameZh) +
          '</h3>' +
          '  <p class="archive-card-meta">' +
          escapeHtml(card.suitZh + ' · ' + card.elementZh + '元素') +
          '</p>' +
          '</button>'
        );
      })
      .join('');

    grid.querySelectorAll('img').forEach(function (imgEl) {
      handleImageFallback(imgEl, imgEl.alt);
    });
  }

  /* ==================== 典藏彈窗檢視 ==================== */
  function openCardModal(cardId) {
    const card = getCardById(cardId);
    if (!card) return;

    state.archive.modalCardId = card.id;
    state.archive.modalReversed = false;
    state.archive.modalFlipped = false;
    renderCardModal();

    const backdrop = document.getElementById('card-modal-backdrop');
    backdrop.hidden = false;
    requestAnimationFrame(function () {
      backdrop.classList.add('is-open');
      requestAnimationFrame(function () {
        state.archive.modalFlipped = true;
        renderCardModal();
      });
    });
    document.getElementById('modal-close-btn').focus();
  }

  function closeCardModal() {
    const backdrop = document.getElementById('card-modal-backdrop');
    backdrop.classList.remove('is-open');
    state.archive.modalCardId = null;
    setTimeout(function () {
      if (!state.archive.modalCardId) {
        backdrop.hidden = true;
      }
    }, 240);
  }

  function stepCardModal(delta) {
    const list = state.archive.filteredCards.length ? state.archive.filteredCards : DECK;
    const idx = list.findIndex(function (c) {
      return c.id === state.archive.modalCardId;
    });
    const baseIdx = idx === -1 ? 0 : idx;
    const nextIdx = (baseIdx + delta + list.length) % list.length;
    state.archive.modalCardId = list[nextIdx].id;
    state.archive.modalReversed = false;
    state.archive.modalFlipped = true;

    const frame = document.getElementById('modal-card-frame');
    if (frame) {
      frame.classList.remove('is-stepping');
      void frame.offsetWidth;
      frame.classList.add('is-stepping');
      setTimeout(function () {
        frame.classList.remove('is-stepping');
      }, 540);
    }
    renderCardModal();
  }

  function renderCardModal() {
    const card = getCardById(state.archive.modalCardId);
    if (!card) return;

    document.getElementById('modal-meta-line').textContent =
      card.suitZh + ' · ' + card.elementZh + '元素 · ' + card.astrology;

    const frame = document.getElementById('modal-card-frame');
    const frontFace = document.getElementById('modal-face-front');
    const img = document.getElementById('modal-card-img');
    const flipHint = document.getElementById('modal-flip-hint');

    img.src = card.image;
    img.alt = card.nameZh + '（' + card.nameEn + '）';
    handleImageFallback(img, card.nameZh);

    frame.classList.toggle('is-flipped', !!state.archive.modalFlipped);
    frontFace.classList.toggle('is-reversed', !!state.archive.modalReversed);

    if (flipHint) {
      flipHint.textContent = state.archive.modalFlipped
        ? '點擊牌面可翻轉檢視 1909 玫瑰百合牌背'
        : '點擊牌背可翻開檢視牌面圖像';
    }

    const orientBtn = document.getElementById('modal-orientation-btn');
    orientBtn.textContent = state.archive.modalReversed ? '恢復正位檢視' : '預覽逆位旋轉';

    document.getElementById('modal-card-title').textContent = card.numeral + '. ' + card.nameZh;
    document.getElementById('modal-card-subtitle').textContent = card.nameEn;

    document.getElementById('modal-keywords-up').textContent = card.keywordsUpright.join(' · ');
    document.getElementById('modal-meaning-up').textContent = card.uprightMeaning;
    document.getElementById('modal-keywords-rev').textContent = card.keywordsReversed.join(' · ');
    document.getElementById('modal-meaning-rev').textContent = card.reversedMeaning;
    document.getElementById('modal-symbolism').textContent = card.symbolism;
  }

  /* ==================== 事件綁定與初始化 ==================== */
  function bindEvents() {
    // 導覽與路由
    document.querySelectorAll('[data-nav]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        navigateTo(el.getAttribute('data-nav'));
      });
    });

    window.addEventListener('hashchange', syncRouteFromHash);

    document.getElementById('header-start-btn').addEventListener('click', function () {
      navigateTo('celtic-cross');
    });

    document.getElementById('hero-celtic-btn').addEventListener('click', function () {
      navigateTo('celtic-cross');
    });

    document.getElementById('hero-archive-btn').addEventListener('click', function () {
      navigateTo('archive');
    });

    const mobileToggle = document.getElementById('mobile-menu-toggle');
    const mobileDrawer = document.getElementById('mobile-nav-drawer');
    mobileToggle.addEventListener('click', function () {
      const nextHidden = !mobileDrawer.hidden;
      mobileDrawer.hidden = nextHidden;
      mobileToggle.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
    });

    // 今日神諭
    document.getElementById('draw-daily-btn').addEventListener('click', drawDailyOracle);
    document.getElementById('daily-card-trigger').addEventListener('click', drawDailyOracle);

    document.getElementById('daily-inspect-archive-btn').addEventListener('click', function () {
      if (state.daily.card) {
        openCardModal(state.daily.card.id);
      }
    });

    document.getElementById('daily-to-celtic-btn').addEventListener('click', function () {
      if (state.daily.card) {
        const qInput = document.getElementById('celtic-question-input');
        if (qInput && !qInput.value.trim()) {
          qInput.value = '延續今日神諭「' + state.daily.card.nameZh + '」的提醒，我當前的局勢關鍵為何？';
        }
      }
      navigateTo('celtic-cross');
    });

    // 凱爾特十字控制
    document.querySelectorAll('.preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const qInput = document.getElementById('celtic-question-input');
        if (qInput) {
          qInput.value = btn.getAttribute('data-preset') || '';
          qInput.focus();
        }
      });
    });

    document.getElementById('shuffle-draw-btn').addEventListener('click', startCelticReading);
    document.getElementById('reveal-next-btn').addEventListener('click', revealNextSlot);
    document.getElementById('reveal-all-btn').addEventListener('click', revealAllSlots);
    document.getElementById('reset-celtic-btn').addEventListener('click', resetCelticReading);
    document.getElementById('save-reading-btn').addEventListener('click', saveCurrentCelticToJournal);

    document.getElementById('celtic-board').addEventListener('click', function (e) {
      const trigger = e.target.closest('[data-slot-trigger]');
      if (!trigger) return;
      const posIdx = parseInt(trigger.getAttribute('data-slot-trigger'), 10);
      handleSlotClick(posIdx);
    });

    document.querySelectorAll('[data-scroll-tab]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        switchScrollTab(tabBtn.getAttribute('data-scroll-tab'));
      });
    });

    // 事件委派：詳情、捲宗、四元素跳轉、78張典藏彈窗
    document.addEventListener('click', function (e) {
      const inspectEl = e.target.closest('[data-inspect-card]');
      if (inspectEl) {
        openCardModal(inspectEl.getAttribute('data-inspect-card'));
        return;
      }

      if (e.target.closest('#jump-to-elements-from-scroll') || e.target.closest('#synth-to-elements-btn')) {
        state.elements.source = 'celtic';
        navigateTo('elements');
        return;
      }

      const loadJournalBtn = e.target.closest('[data-load-journal]');
      if (loadJournalBtn) {
        loadJournalRecord(loadJournalBtn.getAttribute('data-load-journal'));
        return;
      }

      const delJournalBtn = e.target.closest('[data-delete-journal]');
      if (delJournalBtn) {
        deleteJournalRecord(delJournalBtn.getAttribute('data-delete-journal'));
        return;
      }

      const dirPosBtn = e.target.closest('[data-dir-pos]');
      if (dirPosBtn && state.celtic.slots.length > 0) {
        handleSlotClick(parseInt(dirPosBtn.getAttribute('data-dir-pos'), 10));
      }
    });

    document.getElementById('clear-journal-btn').addEventListener('click', function () {
      state.journal = [];
      persistJournal();
      renderJournal();
    });

    // 四元素分析頁控制
    document.querySelectorAll('[data-element-source]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.elements.source = btn.getAttribute('data-element-source');
        renderElementsView();
      });
    });

    document.getElementById('draw-quad-elements-btn').addEventListener('click', drawQuadElementsSpread);

    // 78 張典藏篩選
    document.querySelectorAll('.archive-suit-tabs [data-suit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.archive-suit-tabs [data-suit]').forEach(function (b) {
          b.classList.remove('is-active');
        });
        btn.classList.add('is-active');
        state.archive.suit = btn.getAttribute('data-suit');
        filterArchiveDeck();
      });
    });

    document.getElementById('archive-element-filter').addEventListener('change', function (e) {
      state.archive.element = e.target.value;
      filterArchiveDeck();
    });

    document.getElementById('archive-search-input').addEventListener('input', function (e) {
      state.archive.query = e.target.value;
      filterArchiveDeck();
    });

    // 典藏彈窗控制
    document.getElementById('modal-card-frame').addEventListener('click', function () {
      if (!state.archive.modalCardId) return;
      state.archive.modalFlipped = !state.archive.modalFlipped;
      renderCardModal();
    });
    document.getElementById('modal-close-btn').addEventListener('click', closeCardModal);
    document.getElementById('modal-prev-btn').addEventListener('click', function () {
      stepCardModal(-1);
    });
    document.getElementById('modal-next-btn').addEventListener('click', function () {
      stepCardModal(1);
    });
    document.getElementById('modal-orientation-btn').addEventListener('click', function () {
      state.archive.modalReversed = !state.archive.modalReversed;
      if (!state.archive.modalFlipped) {
        state.archive.modalFlipped = true;
      }
      renderCardModal();
    });
    document.getElementById('card-modal-backdrop').addEventListener('click', function (e) {
      if (e.target.id === 'card-modal-backdrop') {
        closeCardModal();
      }
    });

    document.addEventListener('keydown', function (e) {
      const backdrop = document.getElementById('card-modal-backdrop');
      if (backdrop.hidden) return;
      if (e.key === 'Escape') {
        closeCardModal();
      } else if (e.key === 'ArrowLeft') {
        stepCardModal(-1);
      } else if (e.key === 'ArrowRight') {
        stepCardModal(1);
      }
    });
  }

  /* ==================== 3D 傾斜與金色箔面光澤（Golden Foil Sheen） ==================== */
  function updateCardFoilAndTilt(el, clientX, clientY, options) {
    if (!el) return;
    const opts = options || {};
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const rawPx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const rawPy = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const maxTilt = opts.maxTilt || 12;

    let nx = (rawPx - 0.5) * 2;
    let ny = (rawPy - 0.5) * 2;
    let foilX = rawPx;
    let foilY = rawPy;

    if (opts.isRotated90) {
      // 位置 II 橫跨牌為順時針 90 度：螢幕 X 對應牌面局部 Y，螢幕 Y 對應局部 -X
      const localNx = ny;
      const localNy = -nx;
      nx = localNx;
      ny = localNy;
      foilX = (localNx + 1) * 0.5;
      foilY = (localNy + 1) * 0.5;
    }

    if (opts.isMirroredX) {
      // 已翻面 rotateY(180deg) 時，正面層水平座標呈鏡像對映
      foilX = 1 - foilX;
    }

    const tiltX = (-ny * maxTilt).toFixed(2) + 'deg';
    const tiltY = (nx * maxTilt).toFixed(2) + 'deg';
    const shadowX = (-nx * 14).toFixed(1) + 'px';
    const shadowY = (-ny * 10 + 18).toFixed(1) + 'px';
    const foilAngle = (118 + nx * 26).toFixed(1) + 'deg';

    el.classList.add('is-tilting');
    el.style.setProperty('--tilt-x', tiltX);
    el.style.setProperty('--tilt-y', tiltY);
    el.style.setProperty('--tilt-scale', opts.scale ? String(opts.scale) : '1.04');
    el.style.setProperty('--shadow-x', shadowX);
    el.style.setProperty('--shadow-y', shadowY);
    el.style.setProperty('--foil-x', (foilX * 100).toFixed(1) + '%');
    el.style.setProperty('--foil-y', (foilY * 100).toFixed(1) + '%');
    el.style.setProperty('--foil-px', foilX.toFixed(3));
    el.style.setProperty('--foil-py', foilY.toFixed(3));
    el.style.setProperty('--foil-angle', foilAngle);
    el.style.setProperty('--foil-opacity', '1');
  }

  function resetCardFoilAndTilt(el) {
    if (!el) return;
    el.classList.remove('is-tilting');
    el.style.removeProperty('--tilt-x');
    el.style.removeProperty('--tilt-y');
    el.style.removeProperty('--tilt-scale');
    el.style.removeProperty('--shadow-x');
    el.style.removeProperty('--shadow-y');
    el.style.setProperty('--foil-opacity', '0');
  }

  function bindInteractiveFoilTilt() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    // 1. 凱爾特十字已翻開卡牌
    const celticBoard = document.getElementById('celtic-board');
    let activeSlotBtn = null;
    if (celticBoard) {
      celticBoard.addEventListener('pointermove', function (e) {
        const slotBtn = e.target.closest('.slot-card-btn.is-revealed');
        if (activeSlotBtn && activeSlotBtn !== slotBtn) {
          resetCardFoilAndTilt(activeSlotBtn);
        }
        activeSlotBtn = slotBtn;
        if (!slotBtn) return;
        const isPos2 = slotBtn.getAttribute('data-slot-trigger') === '2';
        updateCardFoilAndTilt(slotBtn, e.clientX, e.clientY, {
          maxTilt: 13,
          scale: 1.05,
          isMirroredX: true,
          isRotated90: isPos2
        });
      });

      celticBoard.addEventListener('pointerleave', function () {
        if (activeSlotBtn) {
          resetCardFoilAndTilt(activeSlotBtn);
          activeSlotBtn = null;
        }
      });
    }

    // 2. 今日神諭翻開後卡牌
    const dailyBtn = document.getElementById('daily-card-trigger');
    if (dailyBtn) {
      dailyBtn.addEventListener('pointermove', function (e) {
        if (!dailyBtn.classList.contains('is-flipped')) return;
        updateCardFoilAndTilt(dailyBtn, e.clientX, e.clientY, {
          maxTilt: 10,
          scale: 1.02,
          isMirroredX: true
        });
      });
      dailyBtn.addEventListener('pointerleave', function () {
        resetCardFoilAndTilt(dailyBtn);
      });
    }

    // 3. 七十八卷典藏彈窗牌面
    const modalFrame = document.getElementById('modal-card-frame');
    if (modalFrame) {
      modalFrame.addEventListener('pointermove', function (e) {
        if (!modalFrame.classList.contains('is-flipped')) return;
        updateCardFoilAndTilt(modalFrame, e.clientX, e.clientY, {
          maxTilt: 11,
          scale: 1.02,
          isMirroredX: true
        });
      });
      modalFrame.addEventListener('pointerleave', function () {
        resetCardFoilAndTilt(modalFrame);
      });
    }

    // 4. 七十八卷典藏網格卡片
    const archiveGrid = document.getElementById('archive-grid');
    let activeArchiveCard = null;
    if (archiveGrid) {
      archiveGrid.addEventListener('pointermove', function (e) {
        const cardBtn = e.target.closest('.archive-card');
        if (activeArchiveCard && activeArchiveCard !== cardBtn) {
          resetCardFoilAndTilt(activeArchiveCard);
        }
        activeArchiveCard = cardBtn;
        if (!cardBtn) return;
        updateCardFoilAndTilt(cardBtn, e.clientX, e.clientY, {
          maxTilt: 8,
          scale: 1.02,
          isMirroredX: false
        });
      });
      archiveGrid.addEventListener('pointerleave', function () {
        if (activeArchiveCard) {
          resetCardFoilAndTilt(activeArchiveCard);
          activeArchiveCard = null;
        }
      });
    }
  }

  /* ==================== 絲絨桌布飄浮金粉粒子 Canvas ==================== */
  function initGoldDustParticles() {
    const canvas = document.getElementById('gold-dust-canvas');
    const surface = document.getElementById('celtic-table-surface');
    if (!canvas || !surface) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = null;
    let particles = [];
    const pointer = { x: -999, y: -999, active: false };

    const palette = [
      '248, 224, 152',
      '226, 184, 96',
      '255, 240, 194',
      '197, 155, 92'
    ];

    function createParticle(randomY) {
      const r = 0.7 + Math.random() * 1.9;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : height + 10 + Math.random() * 30,
        r: r,
        vy: -(0.16 + Math.random() * 0.34),
        vx: (Math.random() - 0.5) * 0.14,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.012 + Math.random() * 0.022,
        swayAmp: 0.18 + Math.random() * 0.35,
        baseAlpha: 0.24 + Math.random() * 0.56,
        rgb: palette[Math.floor(Math.random() * palette.length)]
      };
    }

    function resizeCanvas() {
      const rect = surface.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      width = rect.width;
      height = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = Math.max(36, Math.min(64, Math.round((width * height) / 9500)));
      if (particles.length === 0) {
        for (let i = 0; i < targetCount; i++) {
          particles.push(createParticle(true));
        }
      } else if (particles.length < targetCount) {
        while (particles.length < targetCount) {
          particles.push(createParticle(true));
        }
      } else if (particles.length > targetCount) {
        particles = particles.slice(0, targetCount);
      }
    }

    function tick() {
      if (state.route !== 'celtic-cross' || document.hidden) {
        rafId = null;
        return;
      }

      if (!width || !height) {
        resizeCanvas();
      }

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.phaseSpeed;
        const sway = Math.sin(p.phase) * p.swayAmp;

        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 1 && distSq < 12000) {
            const dist = Math.sqrt(distSq);
            const push = ((110 - dist) / 110) * 0.32;
            p.x += (dx / dist) * push;
            p.y += (dy / dist) * push;
          }
        }

        p.x += p.vx + sway * 0.35;
        p.y += p.vy;

        if (p.y < -12) {
          particles[i] = createParticle(false);
          continue;
        }
        if (p.x < -12) p.x = width + 8;
        if (p.x > width + 12) p.x = -8;

        const twinkle = 0.55 + 0.45 * Math.sin(p.phase * 1.4);
        const alpha = p.baseAlpha * twinkle;

        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.4);
        grad.addColorStop(0, 'rgba(' + p.rgb + ', ' + alpha.toFixed(3) + ')');
        grad.addColorStop(0.45, 'rgba(' + p.rgb + ', ' + (alpha * 0.42).toFixed(3) + ')');
        grad.addColorStop(1, 'rgba(' + p.rgb + ', 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 3.4, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    }

    function startOrResume() {
      resizeCanvas();
      if (!rafId && state.route === 'celtic-cross' && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    }

    window.__resumeGoldDustCanvas = startOrResume;

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(function () {
        if (state.route === 'celtic-cross') {
          resizeCanvas();
        }
      });
      ro.observe(surface);
    }
    window.addEventListener('resize', resizeCanvas);

    surface.addEventListener('pointermove', function (e) {
      const rect = surface.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    });

    surface.addEventListener('pointerleave', function () {
      pointer.active = false;
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.route === 'celtic-cross') {
        startOrResume();
      }
    });

    startOrResume();
  }

  function bootstrap() {
    state.journal = loadJournal();
    initPositionDirectory();
    renderDailyOracle();
    renderCelticBoard();
    renderCelticScrollPanel();
    syncCelticButtons();
    renderJournal();
    filterArchiveDeck();
    renderElementsView();
    bindEvents();
    bindInteractiveFoilTilt();
    initGoldDustParticles();
    syncRouteFromHash();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
