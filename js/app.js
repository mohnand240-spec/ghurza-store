/* =====================================================================
   GHURZA (غُرزة) v2 — Storefront, Multimedia, Routing & Admin Dashboard
   Note: Client-side state persists in localStorage + IndexedDB for preview.
   Connect to backend/migrations/001_init.sql for real multi-user production.
   ===================================================================== */

(() => {
  'use strict';

  const { STORAGE_KEY, DEFAULT_STATE } = window.GHURZA_CONFIG;
  const I18N = window.GHURZA_I18N;
  const MEDIA = window.GHURZA_MEDIA;

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return deepClone(DEFAULT_STATE);
      const p = JSON.parse(raw);
      return {
        ...deepClone(DEFAULT_STATE),
        ...p,
        settings: { ...DEFAULT_STATE.settings, ...(p.settings || {}) },
        adminCreds: { ...DEFAULT_STATE.adminCreds, ...(p.adminCreds || {}) },
        session: { ...DEFAULT_STATE.session, ...(p.session || {}) },
      };
    } catch {
      return deepClone(DEFAULT_STATE);
    }
  }

  let state = loadState();
  let activeCategory = 'all';
  let activeSubCategory = '';
  let activeSpotlight = 'all';
  let activeSort = 'featured';
  let searchQuery = '';
  let minPrice = '';
  let maxPrice = '';
  let selectedColors = {};
  let selectedSizes = {};
  let editingPriceId = null;
  let adminProdSearch = '';
  let currentProductId = null;
  let isSubmittingOrder = false;

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const csvSafe = s => {
    const str = String(s ?? '').replace(/"/g, '""');
    return /^[=+\-@\t\r]/.test(str) ? `"'${str}"` : `"${str}"`;
  };
  const t = key => (I18N[state.lang] && I18N[state.lang][key]) || I18N.ar[key] || key;
  const fmtPrice = v => `${(Number(v) || 0).toLocaleString('en-US')} ${state.settings.currency}`;

  function logAudit(action) {
    const actor = state.session.role === 'admin' ? state.adminCreds.name : 'مستخدم';
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    state.auditLog = state.auditLog || [];
    state.auditLog.unshift({ at: stamp, actor, action });
    if (state.auditLog.length > 80) state.auditLog.length = 80;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      showToast('امتلأت مساحة الحفظ في المتصفح — استخدمي إدارة الوسائط (IndexedDB) أو Backend');
      return false;
    }
  }

  let toastTimer;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  /* Resolve either static path, data URL, or idb:// media reference */
  async function hydrateMediaElements(root = document) {
    const nodes = root.querySelectorAll('[data-media-ref]');
    for (const el of nodes) {
      const ref = el.getAttribute('data-media-ref');
      if (!ref) continue;
      if (ref.startsWith('idb://')) {
        const url = await MEDIA.getMediaUrl(ref);
        if (url) el.src = url;
      } else {
        el.src = ref;
      }
    }
  }

  function prodDisplayName(p) { return state.lang === 'en' && p.nameEn ? p.nameEn : p.name; }
  function prodDisplayDesc(p) { return state.lang === 'en' && p.descEn ? p.descEn : p.desc; }
  function catDisplayName(c) { return state.lang === 'en' && c.nameEn ? c.nameEn : c.nameAr; }

  /* ---------- Apply Language / Branding / Session ---------- */
  function applyBrandingAndLang() {
    const isEn = state.lang === 'en';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = isEn ? 'ltr' : 'rtl';
    document.getElementById('lang-toggle-btn').textContent = t('langSwitch');

    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => {
      el.placeholder = t(el.dataset.i18nPh);
    });

    const s = state.settings;
    document.title = `${s.brandAr} — ${isEn ? 'Handmade Crochet Bags' : 'حقائب كروشيه فاخرة مشغولة باليد'}`;
    document.getElementById('brand-name-display').textContent = s.brandAr;
    document.getElementById('brand-sub-display').textContent = s.brandEn;
    document.getElementById('footer-brand-name').textContent = s.brandAr;
    document.getElementById('footer-copy-brand').textContent = s.brandAr;
    document.getElementById('announcement-text').textContent = isEn && s.announcementEn ? s.announcementEn : s.announcement;
    document.getElementById('hero-kicker').textContent = isEn && s.heroKickerEn ? s.heroKickerEn : s.heroKicker;
    document.getElementById('hero-title').innerHTML = esc(isEn && s.heroTitleEn ? s.heroTitleEn : s.heroTitle).replace(/\n/g, '<br />');
    document.getElementById('hero-subtitle').textContent = isEn && s.heroSubtitleEn ? s.heroSubtitleEn : s.heroSubtitle;

    document.getElementById('footer-whatsapp').innerHTML = `${isEn ? 'WhatsApp' : 'واتساب'}: <span dir="ltr" class="bidi-ltr">${esc(s.whatsapp)}</span>`;
    document.getElementById('footer-instagram').innerHTML = `${isEn ? 'Instagram' : 'إنستجرام'}: <span dir="ltr" class="bidi-ltr">${esc(s.instagram)}</span>`;
    document.getElementById('footer-location').textContent = s.location;
    const waDigits = (s.whatsapp || '').replace(/\D/g, '') || '201004528891';
    document.getElementById('fab-wa-link').href = `https://wa.me/${waDigits.startsWith('0') ? '2' + waDigits : waDigits}`;

    const heroEl = document.getElementById('hero-img-el');
    heroEl.setAttribute('data-media-ref', s.heroImage || 'images/hero.jpg');
    const storyEl = document.getElementById('story-img-el');
    storyEl.setAttribute('data-media-ref', s.storyImage || 'images/atelier.jpg');
    const authEl = document.getElementById('auth-visual-img');
    authEl.setAttribute('data-media-ref', s.storyImage || 'images/atelier.jpg');
    hydrateMediaElements(document);

    // Auth modal editable text
    document.getElementById('auth-modal-title').textContent = s.authTitle;
    document.getElementById('auth-modal-subtitle').textContent = s.authSubtitle;
    document.getElementById('auth-visual-quote').textContent = s.authQuote;
    document.getElementById('auth-visual-brand').textContent = s.brandAr;

    // Demo credentials box
    if (state.adminCreds.customized) {
      document.querySelector('.demo-cred-title').textContent = 'تم تخصيص بيانات دخول الإدارة';
      document.getElementById('demo-email-hint').textContent = state.adminCreds.email;
      document.getElementById('demo-pw-hint').textContent = '••••••';
      document.getElementById('fill-demo-btn').hidden = true;
    } else {
      document.querySelector('.demo-cred-title').textContent = 'بيانات التجربة (قابلة للتعديل بعد الدخول)';
      document.getElementById('demo-email-hint').textContent = state.adminCreds.email;
      document.getElementById('demo-pw-hint').textContent = state.adminCreds.password;
      document.getElementById('fill-demo-btn').hidden = false;
    }

    const isAdmin = state.session.role === 'admin';
    const isCustomer = state.session.role === 'customer';
    document.getElementById('admin-bar').hidden = !isAdmin;
    document.getElementById('admin-bar-name').textContent = state.adminCreds.name || 'مريم';
    document.getElementById('inline-edit-banner').hidden = !(isAdmin && state.session.inlineEdit);
    const tBtn = document.getElementById('toggle-inline-edit-btn');
    tBtn.classList.toggle('active', Boolean(isAdmin && state.session.inlineEdit));
    tBtn.textContent = state.session.inlineEdit ? 'إيقاف تعديل الأسعار' : 'تعديل الأسعار مباشرة';

    const accLabel = document.getElementById('account-label');
    if (isAdmin) accLabel.textContent = t('admin');
    else if (isCustomer) {
      const c = state.customers.find(x => x.email === state.session.customerEmail);
      accLabel.textContent = c ? c.name.split(' ')[0] : t('myAccount');
    } else accLabel.textContent = t('login');

    const cartQty = state.cart.reduce((sum, i) => sum + i.qty, 0);
    const cc = document.getElementById('cart-count');
    cc.textContent = cartQty; cc.hidden = cartQty === 0;
    document.getElementById('fab-cart-count').textContent = cartQty;
    document.getElementById('drawer-cart-count').textContent = `(${cartQty})`;

    const wc = document.getElementById('wishlist-count');
    wc.textContent = state.wishlist.length; wc.hidden = state.wishlist.length === 0;
    document.getElementById('orders-badge').textContent = state.orders.length;
  }

  /* ---------- Categories & Filtering ---------- */
  function renderCategoryTabs() {
    const parents = state.categories.filter(c => !c.parent);
    document.getElementById('filter-tabs').innerHTML = parents.map(c => `
      <button type="button" class="filter-tab ${activeCategory === c.slug ? 'active' : ''}" data-category="${esc(c.slug)}">${esc(catDisplayName(c))}</button>
    `).join('');

    const subs = state.categories.filter(c => c.parent === activeCategory);
    const subRow = document.getElementById('subcategory-row');
    if (subs.length) {
      subRow.hidden = false;
      subRow.innerHTML = `
        <button type="button" class="spotlight-btn ${activeSubCategory === '' ? 'active' : ''}" data-subcat="">${state.lang === 'en' ? 'All in category' : 'الكل ضمن القسم'}</button>
        ${subs.map(sc => `<button type="button" class="spotlight-btn ${activeSubCategory === sc.slug ? 'active' : ''}" data-subcat="${esc(sc.slug)}">${esc(catDisplayName(sc))}</button>`).join('')}
      `;
    } else {
      subRow.hidden = true;
      activeSubCategory = '';
    }
  }

  function getFilteredProducts() {
    let list = state.products.filter(p => p.status !== 'hidden');
    if (activeSpotlight === 'best') list = list.filter(p => p.isBestSeller);
    else if (activeSpotlight === 'new') list = list.filter(p => p.isNew);
    else if (activeSpotlight === 'featured') list = list.filter(p => p.isFeatured);

    if (activeCategory !== 'all') list = list.filter(p => p.category === activeCategory);
    if (activeSubCategory) list = list.filter(p => p.subCategory === activeSubCategory);

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(p =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.nameEn || '').toLowerCase().includes(q) ||
        (p.desc || '').toLowerCase().includes(q) ||
        (p.material || '').toLowerCase().includes(q) ||
        (p.colors || []).some(c => (c.name || '').toLowerCase().includes(q))
      );
    }
    if (minPrice !== '' && !isNaN(Number(minPrice))) list = list.filter(p => p.price >= Number(minPrice));
    if (maxPrice !== '' && !isNaN(Number(maxPrice))) list = list.filter(p => p.price <= Number(maxPrice));

    if (activeSort === 'price-asc') list.sort((a, b) => a.price - b.price);
    else if (activeSort === 'price-desc') list.sort((a, b) => b.price - a.price);
    else if (activeSort === 'newest') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    else list.sort((a, b) => (a.sortOrder || 999) - (b.sortOrder || 999));
    return list;
  }

  function renderProductCardHtml(p, isInlineEdit = false, idx = 0) {
    const saved = state.wishlist.includes(p.id);
    const colors = p.colors && p.colors.length ? p.colors : [{ name: 'كريمي', hex: '#E8E1D3' }];
    const cIdx = selectedColors[p.id] ?? 0;
    const isEditing = isInlineEdit && editingPriceId === p.id;
    const hasVideo = (p.videos || []).length > 0;
    const hasAudio = (p.audios || []).length > 0;
    const avgRating = (p.reviews && p.reviews.length)
      ? Math.round(p.reviews.reduce((s, r) => s + r.rating, 0) / p.reviews.length)
      : 5;

    return `
      <article class="product-card" data-id="${esc(p.id)}">
        <div class="product-media" data-open-pdp="${esc(p.id)}">
          <img data-media-ref="${esc(p.image)}" src="${esc(p.image.startsWith('idb://') ? 'images/bag_nora.jpg' : p.image)}" alt="${esc(prodDisplayName(p))}" ${idx >= 6 ? 'loading="lazy"' : ''} decoding="async" />
          <div class="product-badges">
            ${p.tag ? `<span class="product-tag ${p.tagTone === 'accent' ? 'accent' : ''}">${esc(p.tag)}</span>` : ''}
            ${hasVideo ? `<span class="product-tag media-pill">▶ فيديو</span>` : ''}
            ${hasAudio ? `<span class="product-tag media-pill">♪ صوت</span>` : ''}
          </div>
          <button type="button" class="wish-float ${saved ? 'saved' : ''}" data-toggle-wish="${esc(p.id)}" aria-label="Wishlist">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="${saved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M12 20.5s-7.5-4.7-9.2-9.1C1.4 7.8 3.6 4.5 7 4.5c2 0 3.5 1.1 5 2.9 1.5-1.8 3-2.9 5-2.9 3.4 0 5.6 3.3 4.2 6.9-1.7 4.4-9.2 9.1-9.2 9.1Z"/></svg>
          </button>
          <button type="button" class="quick-add-btn" data-quick-add="${esc(p.id)}">${esc(t('addToBag'))}</button>
        </div>
        <div class="product-info">
          <div class="product-top-row">
            <h3 class="product-name" data-open-pdp="${esc(p.id)}">${esc(prodDisplayName(p))}</h3>
            <div class="price-wrap">
              ${p.oldPrice && p.oldPrice > p.price ? `<span class="price-old">${esc(fmtPrice(p.oldPrice))}</span>` : ''}
              <span class="price-current" ${isInlineEdit ? `data-start-price-edit="${esc(p.id)}" style="cursor:pointer;text-decoration:underline;text-decoration-color:var(--accent-dark);"` : ''}>${esc(fmtPrice(p.price))}</span>
            </div>
          </div>
          <p class="product-meta">${esc(p.categoryLabel)} · ${esc(colors[cIdx]?.name || '')} · <span class="stars-row">${'<span class="star-on">★</span>'.repeat(avgRating)}</span></p>
          <div class="product-bottom-row">
            <div class="swatches">
              ${colors.map((c, idx) => `<button type="button" class="swatch ${idx === cIdx ? 'active' : ''}" style="background:${esc(c.hex)}" title="${esc(c.name)}" data-pick-color="${esc(p.id)}" data-color-idx="${idx}"></button>`).join('')}
            </div>
            ${isInlineEdit
              ? `<button type="button" class="inline-edit-trigger" data-start-price-edit="${esc(p.id)}">${esc(t('editPrice'))}</button>`
              : `<span class="product-meta">${p.stock > 0 ? `${t('inStock')} (${p.stock})` : t('outOfStock')}</span>`}
          </div>
          ${isEditing ? `
            <form class="inline-price-editor" data-save-inline-price="${esc(p.id)}">
              <input type="number" name="newPrice" min="1" value="${esc(p.price)}" autofocus />
              <button type="submit" class="inline-save-btn">${esc(t('save'))}</button>
              <button type="button" class="inline-cancel-btn" data-cancel-inline-price>${esc(t('cancel'))}</button>
            </form>` : ''}
        </div>
      </article>`;
  }

  function renderProducts() {
    renderCategoryTabs();
    const list = getFilteredProducts();
    const grid = document.getElementById('product-grid');
    const empty = document.getElementById('empty-state');
    const isInlineEdit = state.session.role === 'admin' && state.session.inlineEdit;

    document.getElementById('results-count').textContent = state.lang === 'en' ? `${list.length} pieces` : `${list.length} قطعة`;
    if (!list.length) { grid.innerHTML = ''; empty.hidden = false; return; }
    empty.hidden = true;
    grid.innerHTML = list.map((p, idx) => renderProductCardHtml(p, isInlineEdit, idx)).join('');
    hydrateMediaElements(grid);
  }

  /* ---------- Dedicated Full Product Page (Gallery + Video + Audio + Reviews + Similar) ---------- */
  function showView(viewId) {
    document.getElementById('home-view').hidden = viewId !== 'home';
    document.getElementById('product-view').hidden = viewId !== 'product';
    document.getElementById('policy-view').hidden = viewId !== 'policy';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openProductPage(id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    currentProductId = id;
    if (location.hash !== `#product/${id}`) history.pushState(null, '', `#product/${id}`);

    const gallery = p.images && p.images.length ? p.images : [p.image];
    const colors = p.colors && p.colors.length ? p.colors : [{ name: 'كريمي', hex: '#E8E1D3' }];
    const sizes = p.sizes && p.sizes.length ? p.sizes : ['مقاس قياسي'];
    const cIdx = selectedColors[p.id] ?? 0;
    const sIdx = selectedSizes[p.id] ?? 0;
    const discountPct = p.oldPrice > p.price ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100) : 0;
    const similar = state.products.filter(x => x.id !== p.id && x.status !== 'hidden').slice(0, 4);
    const videos = p.videos || [];
    const audios = p.audios || [];
    const reviews = p.reviews || [];

    const container = document.getElementById('product-page-content');
    container.innerHTML = `
      <div class="breadcrumb">
        <button type="button" id="pdp-back-btn">← ${esc(t('backToStore'))}</button>
        <span>/</span><span>${esc(p.categoryLabel)}</span><span>/</span><strong>${esc(prodDisplayName(p))}</strong>
      </div>
      <div class="pdp-layout">
        <div>
          <div class="pdp-gallery glass">
            <div class="pdp-main-stage" id="pdp-main-stage">
              <img id="pdp-main-img" data-media-ref="${esc(gallery[0])}" src="${esc(gallery[0].startsWith('idb://') ? 'images/bag_nora.jpg' : gallery[0])}" alt="${esc(prodDisplayName(p))}" />
            </div>
            <div class="pdp-thumbs">
              ${gallery.map((g, idx) => `
                <button type="button" class="pdp-thumb ${idx === 0 ? 'active' : ''}" data-pdp-thumb="${esc(g)}">
                  <img data-media-ref="${esc(g)}" src="${esc(g.startsWith('idb://') ? 'images/bag_nora.jpg' : g)}" alt="" loading="lazy" />
                </button>`).join('')}
            </div>
          </div>

          ${videos.length ? `
            <div class="media-card glass">
              <h4>▶ ${esc(t('videosTitle'))}</h4>
              ${videos.map((v, i) => `
                <div class="glass-video-player" style="${i > 0 ? 'margin-top:12px;' : ''}">
                  <video id="pdp-vid-${i}" data-media-ref="${esc(v.ref)}" poster="${esc(v.poster || p.image)}" preload="metadata" playsinline></video>
                  <div class="video-controls-bar" data-vid-target="pdp-vid-${i}">
                    <button type="button" data-vid-play>تشغيل / إيقاف</button>
                    <input type="range" class="video-seek" data-vid-seek min="0" max="100" value="0" />
                    <span data-vid-time>0:00 / 0:00</span>
                    <button type="button" data-vid-mute>كتم / صوت</button>
                    <input type="range" data-vid-vol min="0" max="1" step="0.05" value="1" style="width:60px;" aria-label="الصوت" />
                    <button type="button" data-vid-fs>ملء الشاشة</button>
                  </div>
                </div>`).join('')}
            </div>` : ''}

          ${audios.length ? `
            <div class="media-card glass">
              <h4>♪ ${esc(t('audioTitle'))}</h4>
              ${audios.map((a, i) => `
                <div class="glass-audio-player" data-aud-wrap="pdp-aud-${i}">
                  <div class="audio-top"><span>${esc(a.title || `مقطع صوتي ${i + 1}`)}</span><span data-aud-time>0:00 / 0:00</span></div>
                  <audio id="pdp-aud-${i}" data-media-ref="${esc(a.ref)}" preload="metadata"></audio>
                  <div class="audio-controls">
                    <button type="button" class="audio-play-btn" data-aud-play>▶</button>
                    <button type="button" class="btn btn-outline btn-xs" data-aud-skip="-10">−10s</button>
                    <input type="range" class="audio-seek" data-aud-seek min="0" max="100" value="0" />
                    <button type="button" class="btn btn-outline btn-xs" data-aud-skip="10">+10s</button>
                    <input type="range" class="audio-vol" data-aud-vol min="0" max="1" step="0.05" value="1" aria-label="مستوى الصوت" />
                  </div>
                </div>`).join('')}
            </div>` : ''}
        </div>

        <div class="pdp-info glass">
          <span class="section-eyebrow">${esc(p.categoryLabel)}${p.tag ? ` · ${esc(p.tag)}` : ''}</span>
          <h1 class="pdp-title">${esc(prodDisplayName(p))}</h1>
          <div class="pdp-price-bar">
            <span class="pdp-price">${esc(fmtPrice(p.price))}</span>
            ${p.oldPrice > p.price ? `<span class="price-old">${esc(fmtPrice(p.oldPrice))}</span><span class="pdp-discount-badge">خصم ${discountPct}%</span>` : ''}
          </div>
          <p class="product-meta" style="font-size:0.93rem;color:var(--brown-soft);line-height:1.85;">${esc(prodDisplayDesc(p))}</p>

          <div>
            <span class="pdp-spec-label">اللون: <strong id="pdp-color-name">${esc(colors[cIdx]?.name || '')}</strong></span>
            <div class="swatches" style="margin-top:8px;">
              ${colors.map((c, idx) => `<button type="button" class="swatch ${idx === cIdx ? 'active' : ''}" style="width:22px;height:22px;background:${esc(c.hex)}" data-pdp-color="${idx}" title="${esc(c.name)}"></button>`).join('')}
            </div>
          </div>

          <div>
            <span class="pdp-spec-label">المقاس</span>
            <div class="pdp-sizes" style="margin-top:8px;">
              ${sizes.map((sz, idx) => `<button type="button" class="size-pill ${idx === sIdx ? 'active' : ''}" data-pdp-size="${idx}">${esc(sz)}</button>`).join('')}
            </div>
          </div>

          <div class="pdp-specs">
            <div><span class="pdp-spec-label">الخامة</span><strong>${esc(p.material)}</strong></div>
            <div><span class="pdp-spec-label">الأبعاد</span><strong>${esc(p.dimensions)}</strong></div>
            <div><span class="pdp-spec-label">البطانة</span><strong>${esc(p.lining)}</strong></div>
            <div><span class="pdp-spec-label">وقت الشغل</span><strong>${esc(p.hours)}</strong></div>
          </div>

          <div class="form-actions-inline">
            <button type="button" class="btn btn-accent" style="flex:1;" id="pdp-add-btn" ${p.stock <= 0 ? 'disabled' : ''}>${p.stock > 0 ? esc(t('addToBag')) : esc(t('outOfStock'))}</button>
            <button type="button" class="btn btn-outline" data-toggle-wish="${esc(p.id)}">♡</button>
          </div>
          ${state.session.role === 'admin' ? `<button type="button" class="btn btn-brown btn-sm" id="pdp-open-admin">تعديل المنتج / رفع فيديو أو صوت</button>` : ''}
        </div>
      </div>

      <div class="reviews-panel glass">
        <h3 style="margin:0 0 10px;font-family:var(--font-display);font-size:1.5rem;">${esc(t('reviewsTitle'))} (${reviews.length})</h3>
        ${reviews.length ? reviews.map(r => `
          <div class="review-entry">
            <div style="display:flex;justify-content:space-between;font-size:0.86rem;"><strong>${esc(r.author)} ${r.city ? `— ${esc(r.city)}` : ''}</strong><span class="stars-row">${'<span class="star-on">★</span>'.repeat(r.rating || 5)}</span></div>
            <p style="margin:4px 0 0;color:var(--brown-soft);font-size:0.9rem;">${esc(r.text)}</p>
          </div>`).join('') : '<p class="muted" style="font-size:0.88rem;">كوني أول من يشارك تجربته مع هذه القطعة.</p>'}
        <form id="pdp-review-form" class="form-stack" style="margin-top:16px;">
          <div class="form-row-3">
            <input type="text" id="rv-author" required placeholder="اسمك" style="padding:9px 12px;border-radius:8px;border:1px solid var(--line-strong);background:#FFFDF9;" />
            <input type="text" id="rv-city" placeholder="المدينة" style="padding:9px 12px;border-radius:8px;border:1px solid var(--line-strong);background:#FFFDF9;" />
            <select id="rv-rating" style="padding:9px 12px;border-radius:8px;border:1px solid var(--line-strong);background:#FFFDF9;"><option value="5">★★★★★ (5)</option><option value="4">★★★★ (4)</option><option value="3">★★★ (3)</option></select>
          </div>
          <div style="display:flex;gap:10px;">
            <input type="text" id="rv-text" required placeholder="اكتبي رأيك في الشنطة..." style="flex:1;padding:9px 12px;border-radius:8px;border:1px solid var(--line-strong);background:#FFFDF9;" />
            <button type="submit" class="btn btn-accent btn-sm">${esc(t('addReview'))}</button>
          </div>
        </form>
      </div>

      <div style="margin-top:44px;">
        <h3 style="font-family:var(--font-display);font-size:1.7rem;margin:0 0 18px;">${esc(t('similarProducts'))}</h3>
        <div class="product-grid compact">${similar.map(x => renderProductCardHtml(x, false)).join('')}</div>
      </div>
    `;

    showView('product');
    hydrateMediaElements(container);
    wireMediaPlayers(container);
  }

  function wireMediaPlayers(scope) {
    // Video controls (native sound, never autoplay with sound)
    scope.querySelectorAll('[data-vid-target]').forEach(bar => {
      const vid = document.getElementById(bar.dataset.vidTarget);
      if (!vid) return;
      const seek = bar.querySelector('[data-vid-seek]');
      const timeEl = bar.querySelector('[data-vid-time]');
      const vol = bar.querySelector('[data-vid-vol]');
      vid.addEventListener('loadedmetadata', () => {
        timeEl.textContent = `0:00 / ${MEDIA.formatDuration(vid.duration)}`;
      });
      vid.addEventListener('timeupdate', () => {
        if (vid.duration) seek.value = (vid.currentTime / vid.duration) * 100;
        timeEl.textContent = `${MEDIA.formatDuration(vid.currentTime)} / ${MEDIA.formatDuration(vid.duration)}`;
      });
      bar.querySelector('[data-vid-play]').addEventListener('click', () => vid.paused ? vid.play() : vid.pause());
      bar.querySelector('[data-vid-mute]').addEventListener('click', () => { vid.muted = !vid.muted; });
      bar.querySelector('[data-vid-fs]').addEventListener('click', () => {
        if (vid.requestFullscreen) vid.requestFullscreen();
      });
      seek.addEventListener('input', () => { if (vid.duration) vid.currentTime = (seek.value / 100) * vid.duration; });
      vol.addEventListener('input', () => { vid.volume = Number(vol.value); vid.muted = false; });
    });

    // Audio players (single active playback)
    scope.querySelectorAll('[data-aud-wrap]').forEach(wrap => {
      const aud = document.getElementById(wrap.dataset.audWrap);
      if (!aud) return;
      const playBtn = wrap.querySelector('[data-aud-play]');
      const seek = wrap.querySelector('[data-aud-seek]');
      const vol = wrap.querySelector('[data-aud-vol]');
      const timeEl = wrap.querySelector('[data-aud-time]');
      aud.addEventListener('loadedmetadata', () => {
        timeEl.textContent = `0:00 / ${MEDIA.formatDuration(aud.duration)}`;
      });
      aud.addEventListener('timeupdate', () => {
        if (aud.duration) seek.value = (aud.currentTime / aud.duration) * 100;
        timeEl.textContent = `${MEDIA.formatDuration(aud.currentTime)} / ${MEDIA.formatDuration(aud.duration)}`;
      });
      aud.addEventListener('pause', () => { playBtn.textContent = '▶'; });
      aud.addEventListener('play', () => {
        MEDIA.registerAudioPlayback(aud);
        playBtn.textContent = '❚❚';
      });
      playBtn.addEventListener('click', () => {
        if (aud.paused) aud.play();
        else aud.pause();
      });
      wrap.querySelectorAll('[data-aud-skip]').forEach(btn => {
        btn.addEventListener('click', () => {
          aud.currentTime = Math.max(0, Math.min(aud.duration || 0, aud.currentTime + Number(btn.dataset.audSkip)));
        });
      });
      seek.addEventListener('input', () => { if (aud.duration) aud.currentTime = (seek.value / 100) * aud.duration; });
      vol.addEventListener('input', () => { aud.volume = Number(vol.value); });
    });
  }

  /* ---------- Policy Pages ---------- */
  const POLICIES = {
    privacy: `<h2>سياسة الخصوصية</h2><p>تحترم «غُرزة» خصوصية بياناتك الشخصية. لا تُستخدم معلومات التوصيل أو التواصل إلا لإتمام طلبك وتأكيد الشحن.</p><h3>حفظ البيانات وأمانها</h3><ul><li>النسخة التجريبية الحالية تحفظ البيانات محلياً على متصفحك (localStorage + IndexedDB).</li><li>عند الانتقال للإنتاج باستخدام <code>backend/</code> تُشفّر كلمات المرور بـ Argon2id وتُحمى جميع الطلبات باتصال HTTPS وصلاحيات RBAC.</li><li>لا نشارك بيانات العميلات مع أي جهة تسويقية خارجية.</li></ul>`,
    terms: `<h2>شروط الاستخدام</h2><p>باستخدام متجر «غُرزة»، فإنك توافقين على الشروط التالية لضمان تجربة تسوق عادلة وواضحة:</p><ul><li>كل شنطة مشغولة يدوياً، لذا قد يظهر اختلاف طفيف جداً في الغرزة أو الظل يميز القطعة اليدوية.</li><li>الطلبات المخصصة بالألوان تُنفذ بعد تأكيد العميلة لصورة الخيط.</li><li>الدفع الإلكتروني لا يُعتبر مؤكداً إلا بعد التحقق من الخادم أو مزود الدفع الرسمي.</li></ul>`,
    returns: `<h2>سياسة الاستبدال والاسترجاع</h2><ul><li>يمكنك معاينة الشنطة عند الاستلام قبل الدفع.</li><li>يُقبل الاستبدال خلال 7 أيام من تاريخ الاستلام بشرط أن تكون القطعة بحالتها الأصلية وغير مستخدمة.</li><li>الطلبات المصنوعة بمقاس أو لون مخصوص غير قابلة للاسترجاع إلا في حالة وجود عيب صناعي.</li></ul>`,
  };

  function openPolicy(kind) {
    document.getElementById('policy-content').innerHTML = POLICIES[kind] || POLICIES.returns;
    showView('policy');
  }

  /* ---------- Cart & Wishlist ---------- */
  function addToCart(id, qty = 1) {
    const p = state.products.find(x => x.id === id);
    if (!p || p.stock <= 0) { showToast(t('outOfStock')); return; }
    const color = (p.colors && p.colors[selectedColors[id] ?? 0]?.name) || 'كريمي';
    const size = (p.sizes && p.sizes[selectedSizes[id] ?? 0]) || 'قياسي';
    const ex = state.cart.find(i => i.productId === id && i.color === color && i.size === size);
    if (ex) ex.qty = Math.min(p.stock, ex.qty + qty);
    else state.cart.push({ productId: id, color, size, qty });
    saveState();
    applyBrandingAndLang();
    renderCart();
    showToast(`${t('addedToBag')}: ${prodDisplayName(p)}`);
  }

  function calcCartTotals() {
    let subtotal = 0;
    for (const i of state.cart) {
      const p = state.products.find(x => x.id === i.productId);
      if (p) subtotal += Number(p.price) * i.qty;
    }
    let discount = 0;
    if (state.couponApplied) {
      const cp = (state.coupons || []).find(c => c.code === state.couponApplied && c.active);
      if (cp && subtotal >= (cp.minOrder || 0)) discount = Math.round(subtotal * cp.percent / 100);
    }
    const afterDisc = Math.max(0, subtotal - discount);
    const freeAt = Number(state.settings.freeShippingThreshold) || 0;
    const shipping = state.cart.length === 0 || (freeAt > 0 && afterDisc >= freeAt) ? 0 : Number(state.settings.shippingFee) || 0;
    return { subtotal, discount, shipping, total: afterDisc + shipping, freeAt, afterDisc };
  }

  function renderCart() {
    const body = document.getElementById('cart-items-body');
    const foot = document.getElementById('cart-foot');
    const { subtotal, discount, shipping, total, freeAt, afterDisc } = calcCartTotals();

    if (freeAt > 0) {
      const rem = Math.max(0, freeAt - afterDisc);
      document.getElementById('shipping-progress-fill').style.width = `${Math.min(100, (afterDisc / freeAt) * 100)}%`;
      document.getElementById('shipping-progress-text').textContent = rem === 0
        ? 'طلبك مؤهل للشحن المجاني'
        : `أضيفي بقيمة ${fmtPrice(rem)} للحصول على شحن مجاني`;
    }

    const valid = state.cart.filter(i => state.products.some(p => p.id === i.productId));
    if (!valid.length) {
      body.innerHTML = `<div class="drawer-empty">${esc(t('cartEmpty'))}</div>`;
      foot.hidden = true;
      return;
    }
    foot.hidden = false;
    body.innerHTML = valid.map((i, idx) => {
      const p = state.products.find(x => x.id === i.productId);
      return `
        <div class="cart-item">
          <img data-media-ref="${esc(p.image)}" src="${esc(p.image.startsWith('idb://') ? 'images/bag_nora.jpg' : p.image)}" alt="${esc(prodDisplayName(p))}" />
          <div class="cart-item-info">
            <div class="cart-item-top"><h4>${esc(prodDisplayName(p))}</h4><strong>${esc(fmtPrice(p.price * i.qty))}</strong></div>
            <div class="cart-item-sub">${esc(i.color)} · ${esc(i.size || '')}</div>
            <div class="cart-item-bottom">
              <div class="qty-control">
                <button type="button" data-cart-qty="${idx}" data-delta="-1">−</button>
                <span>${i.qty}</span>
                <button type="button" data-cart-qty="${idx}" data-delta="1">+</button>
              </div>
              <button type="button" class="remove-btn" data-cart-remove="${idx}">إزالة</button>
            </div>
          </div>
        </div>`;
    }).join('');
    hydrateMediaElements(body);

    document.getElementById('cart-subtotal').textContent = fmtPrice(subtotal);
    document.getElementById('cart-discount-row').hidden = discount <= 0;
    document.getElementById('cart-discount').textContent = `-${fmtPrice(discount)}`;
    document.getElementById('cart-shipping').textContent = shipping === 0 ? t('free') : fmtPrice(shipping);
    document.getElementById('cart-total').textContent = fmtPrice(total);
    document.getElementById('co-total').textContent = fmtPrice(total);
  }

  function renderWishlist() {
    const body = document.getElementById('wishlist-items-body');
    const items = state.wishlist.map(id => state.products.find(p => p.id === id)).filter(Boolean);
    if (!items.length) { body.innerHTML = `<div class="drawer-empty">المفضلة فاضية حالياً.</div>`; return; }
    body.innerHTML = items.map(p => `
      <div class="cart-item">
        <img data-media-ref="${esc(p.image)}" src="${esc(p.image.startsWith('idb://') ? 'images/bag_nora.jpg' : p.image)}" alt="${esc(prodDisplayName(p))}" />
        <div class="cart-item-info">
          <div class="cart-item-top"><h4>${esc(prodDisplayName(p))}</h4><strong>${esc(fmtPrice(p.price))}</strong></div>
          <div class="cart-item-bottom">
            <button type="button" class="btn btn-accent btn-xs" data-quick-add="${esc(p.id)}">${esc(t('addToBag'))}</button>
            <button type="button" class="remove-btn" data-toggle-wish="${esc(p.id)}">إزالة</button>
          </div>
        </div>
      </div>`).join('');
    hydrateMediaElements(body);
  }

  /* ---------- Admin Dashboard Renderers ---------- */
  function renderAdminOverview() {
    const totalSales = state.orders.reduce((s, o) => s + (o.status !== 'ملغي' ? Number(o.total) : 0), 0);
    const estProfit = Math.round(totalSales * 0.48);
    const newOrders = state.orders.filter(o => o.status === 'جديد').length;

    document.getElementById('admin-kpi-grid').innerHTML = `
      <div class="kpi-card accent"><span>إجمالي المبيعات</span><strong>${esc(fmtPrice(totalSales))}</strong></div>
      <div class="kpi-card"><span>الأرباح التقديرية</span><strong>${esc(fmtPrice(estProfit))}</strong></div>
      <div class="kpi-card"><span>إجمالي الطلبات (${newOrders} جديد)</span><strong>${state.orders.length}</strong></div>
      <div class="kpi-card"><span>المنتجات / العملاء</span><strong>${state.products.length} / ${state.customers.length + 1}</strong></div>
    `;

    const sortedBest = [...state.products].sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0)).slice(0, 5);
    const maxSold = Math.max(1, sortedBest[0]?.soldCount || 1);
    document.getElementById('admin-bestsellers-bars').innerHTML = sortedBest.map(p => `
      <div class="report-bar-row">
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</span>
        <div class="report-track"><div class="report-fill" style="width:${Math.round(((p.soldCount || 0) / maxSold) * 100)}%"></div></div>
        <strong>${p.soldCount || 0} مباعة</strong>
      </div>`).join('');

    const daily = Math.round(totalSales * 0.14);
    const weekly = Math.round(totalSales * 0.46);
    document.getElementById('admin-period-reports').innerHTML = `
      <div class="report-bar-row"><span>اليوم</span><div class="report-track"><div class="report-fill" style="width:24%"></div></div><strong>${esc(fmtPrice(daily))}</strong></div>
      <div class="report-bar-row"><span>الأسبوع</span><div class="report-track"><div class="report-fill" style="width:54%"></div></div><strong>${esc(fmtPrice(weekly))}</strong></div>
      <div class="report-bar-row"><span>الشهر</span><div class="report-track"><div class="report-fill" style="width:100%"></div></div><strong>${esc(fmtPrice(totalSales))}</strong></div>
    `;
  }

  function populateAdminCatSelects() {
    const opts = state.categories.filter(c => c.slug !== 'all').map(c => `<option value="${esc(c.slug)}">${esc(c.nameAr)}</option>`).join('');
    document.getElementById('np-cat').innerHTML = opts;
    document.getElementById('cat-parent').innerHTML = `<option value="">تصنيف رئيسي</option>` +
      state.categories.filter(c => !c.parent && c.slug !== 'all').map(c => `<option value="${esc(c.slug)}">فرعي داخل: ${esc(c.nameAr)}</option>`).join('');
    document.getElementById('media-link-product').innerHTML =
      `<option value="">— بدون ربط الآن —</option>` +
      state.products.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  }

  function renderAdminProducts() {
    populateAdminCatSelects();
    const q = adminProdSearch.trim().toLowerCase();
    const list = state.products.filter(p => !q || p.name.toLowerCase().includes(q) || p.categoryLabel.toLowerCase().includes(q));
    const el = document.getElementById('admin-products-list');
    el.innerHTML = list.map(p => `
      <form class="admin-prod-row ${p.status === 'hidden' ? 'is-hidden' : ''}" data-admin-prod-form="${esc(p.id)}">
        <div class="admin-prod-thumb">
          <img data-media-ref="${esc(p.image)}" src="${esc(p.image.startsWith('idb://') ? 'images/bag_nora.jpg' : p.image)}" alt="${esc(p.name)}" />
          <label class="change-photo-btn">تغيير الصورة
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden data-change-product-image="${esc(p.id)}" />
          </label>
        </div>
        <label>اسم الحقيبة<input type="text" name="name" value="${esc(p.name)}" required /></label>
        <label>السعر<input type="number" name="price" min="1" value="${esc(p.price)}" required /></label>
        <label>قبل الخصم<input type="number" name="oldPrice" min="0" value="${esc(p.oldPrice || 0)}" /></label>
        <label>المخزون<input type="number" name="stock" min="0" value="${esc(p.stock)}" /></label>
        <div class="admin-row-actions">
          <button type="submit" class="btn btn-accent btn-xs">حفظ</button>
          <button type="button" class="btn btn-outline btn-xs" data-toggle-prod-vis="${esc(p.id)}">${p.status === 'hidden' ? 'إظهار' : 'إخفاء'}</button>
          <button type="button" class="btn btn-outline btn-xs" data-dup-prod="${esc(p.id)}">نسخ</button>
          <button type="button" class="btn btn-outline btn-xs btn-danger" data-delete-product="${esc(p.id)}">حذف</button>
        </div>
      </form>`).join('');
    hydrateMediaElements(el);
  }

  async function renderMediaManager() {
    populateAdminCatSelects();
    const grid = document.getElementById('media-manager-grid');
    const meter = document.getElementById('media-storage-meter');
    try {
      const usage = await MEDIA.getStorageUsage();
      meter.innerHTML = `المساحة المستخدمة للوسائط المرفوعة: <strong>${MEDIA.formatBytes(usage.usedFiles)}</strong>` +
        (usage.quota ? ` · إجمالي سعة المتصفح المتاحة: <strong>${MEDIA.formatBytes(usage.quota)}</strong>` : '');

      const items = await MEDIA.listMedia();
      if (!items.length) {
        grid.innerHTML = `<div class="drawer-empty" style="grid-column:1/-1;">مفيش ملفات مرفوعة في مكتبة الوسائط بعد. ارفعي صوراً أو فيديو MP4/WebM أو صوتيات MP3/M4A/WAV من الزر بالأعلى.</div>`;
        return;
      }
      grid.innerHTML = items.map(m => {
        const linkedProd = state.products.find(p => p.id === m.productId);
        let preview = '';
        if (m.kind === 'image') preview = `<img src="${esc(m.url)}" alt="${esc(m.name)}" />`;
        else if (m.kind === 'video') preview = `<video src="${esc(m.url)}" preload="metadata" controls style="width:100%;height:100%;"></video>`;
        else preview = `<div style="padding:12px;text-align:center;width:100%;">♪<audio src="${esc(m.url)}" controls style="width:100%;margin-top:8px;"></audio></div>`;
        return `
          <div class="media-item">
            <div class="media-item-preview">${preview}</div>
            <div class="media-item-meta">
              <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.name)}</strong>
              <span>${m.kind.toUpperCase()} · ${MEDIA.formatBytes(m.size)}</span>
              <span>مرتبط بـ: ${linkedProd ? esc(linkedProd.name) : 'غير مرتبط'}</span>
            </div>
            <div class="media-item-actions">
              <button type="button" class="btn btn-outline btn-xs" data-del-media="${esc(m.id)}">حذف</button>
            </div>
          </div>`;
      }).join('');
    } catch {
      meter.textContent = 'تعذّر فتح مكتبة الوسائط IndexedDB في هذا المتصفح.';
    }
  }

  function renderAdminOrders() {
    const wrap = document.getElementById('admin-orders-list');
    if (!state.orders.length) { wrap.innerHTML = `<div class="drawer-empty">لا توجد طلبات بعد.</div>`; return; }
    wrap.innerHTML = state.orders.map((o, idx) => `
      <div class="order-card">
        <div>
          <h4>طلب #${esc(o.id)} — ${esc(o.customerName)}</h4>
          <div class="order-meta">${esc(o.phone)} · ${esc(o.city)} (${esc(o.address)}) · ${esc(o.payment)}</div>
          <div class="order-meta">${o.items.map(i => `${esc(i.name)} (${esc(i.color)}) × ${i.qty}`).join('، ')}</div>
          <div class="order-meta"><strong>${esc(fmtPrice(o.total))}</strong> · حالة الدفع: ${esc(o.paymentStatus === 'verified' ? 'مؤكد' : 'بانتظار التحقق')} · ${esc(o.date)}</div>
        </div>
        <select class="order-status-select" data-order-status="${idx}">
          ${['جديد', 'قيد التنفيذ', 'تم الشحن', 'مكتمل', 'ملغي', 'استرجاع'].map(st => `<option ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
      </div>`).join('');
  }

  function renderAdminCatalog() {
    populateAdminCatSelects();
    document.getElementById('admin-categories-list').innerHTML = state.categories.filter(c => c.slug !== 'all').map(c => `
      <div class="audit-row">
        <span>${esc(c.nameAr)} ${c.parent ? `<span class="muted">(فرعي داخل ${esc(c.parent)})</span>` : ''}</span>
        <button type="button" class="remove-btn" data-del-cat="${esc(c.slug)}">حذف</button>
      </div>`).join('');

    document.getElementById('admin-coupons-list').innerHTML = (state.coupons || []).map((c, idx) => `
      <div class="audit-row">
        <span><strong>${esc(c.code)}</strong> — خصم ${c.percent}% (حد أدنى ${c.minOrder || 0})</span>
        <button type="button" class="remove-btn" data-del-coupon="${idx}">حذف</button>
      </div>`).join('');
  }

  function renderAdminTeam() {
    document.getElementById('admin-customers-list').innerHTML = state.customers.length
      ? state.customers.map(c => `<div class="audit-row"><span><strong>${esc(c.name)}</strong> · ${esc(c.email)}</span></div>`).join('')
      : '<div class="muted" style="font-size:0.84rem;">لا يوجد عملاء مسجلون بعد.</div>';

    document.getElementById('admin-staff-list').innerHTML = (state.staff || []).map(st => `
      <div class="audit-row"><span><strong>${esc(st.name)}</strong> (${esc(st.email)})</span><span>${esc(st.role)}</span></div>`).join('');
  }

  function renderAdminAudit() {
    document.getElementById('admin-audit-log').innerHTML = (state.auditLog || []).slice(0, 25).map(l => `
      <div class="audit-row"><span><strong>${esc(l.actor)}</strong>: ${esc(l.action)}</span><span class="muted">${esc(l.at)}</span></div>`).join('');
  }

  function populateSettingsForm() {
    const s = state.settings;
    document.getElementById('set-brand-ar').value = s.brandAr;
    document.getElementById('set-brand-en').value = s.brandEn;
    document.getElementById('set-announcement').value = s.announcement;
    document.getElementById('set-hero-title').value = s.heroTitle;
    document.getElementById('set-hero-subtitle').value = s.heroSubtitle;
    document.getElementById('set-currency').value = s.currency;
    document.getElementById('set-shipping').value = s.shippingFee;
    document.getElementById('set-free-ship').value = s.freeShippingThreshold;
    document.getElementById('set-whatsapp').value = s.whatsapp;
    document.getElementById('set-instagram').value = s.instagram;
    document.getElementById('set-location').value = s.location;
    document.getElementById('set-hero-preview').setAttribute('data-media-ref', s.heroImage || 'images/hero.jpg');
    document.getElementById('set-story-preview').setAttribute('data-media-ref', s.storyImage || 'images/atelier.jpg');
    hydrateMediaElements(document.getElementById('store-settings-form'));

    document.getElementById('cred-name').value = state.adminCreds.name;
    document.getElementById('cred-email').value = state.adminCreds.email;
    document.getElementById('cred-password').value = state.adminCreds.password;
    document.getElementById('cred-auth-title').value = s.authTitle;
    document.getElementById('cred-auth-sub').value = s.authSubtitle;
    document.getElementById('cred-auth-quote').value = s.authQuote;
  }

  function switchAdminTab(tab) {
    document.querySelectorAll('[data-admin-tab]').forEach(b => b.classList.toggle('active', b.dataset.adminTab === tab));
    document.querySelectorAll('[data-admin-pane]').forEach(p => { p.hidden = p.dataset.adminPane !== tab; });
    if (tab === 'overview') renderAdminOverview();
    else if (tab === 'prices') renderAdminProducts();
    else if (tab === 'media') renderMediaManager();
    else if (tab === 'orders') renderAdminOrders();
    else if (tab === 'catalog') renderAdminCatalog();
    else if (tab === 'team') renderAdminTeam();
    else if (tab === 'settings') populateSettingsForm();
    else if (tab === 'credentials') { populateSettingsForm(); renderAdminAudit(); }
  }

  function openAdminManager(tab = 'overview') {
    if (state.session.role !== 'admin') { openAuthModal('admin'); return; }
    switchAdminTab(tab);
    openModal('admin-modal');
  }

  /* ---------- Modals / Drawers Helpers ---------- */
  function openModal(id) { document.getElementById(id).hidden = false; document.body.style.overflow = 'hidden'; }
  function closeModal(id) {
    document.getElementById(id).hidden = true;
    if (![...document.querySelectorAll('.modal-backdrop')].some(el => !el.hidden)) document.body.style.overflow = '';
  }
  function openDrawer(dId, bId) {
    document.getElementById(bId).hidden = false;
    const d = document.getElementById(dId);
    d.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => d.classList.add('open'));
    document.body.style.overflow = 'hidden';
  }
  function closeDrawer(dId, bId) {
    const d = document.getElementById(dId);
    d.classList.remove('open');
    d.setAttribute('aria-hidden', 'true');
    setTimeout(() => { document.getElementById(bId).hidden = true; document.body.style.overflow = ''; }, 240);
  }
  function switchAuthTab(tab) {
    document.querySelectorAll('[data-auth-tab]').forEach(b => b.classList.toggle('active', b.dataset.authTab === tab));
    document.getElementById('login-customer-form').hidden = tab !== 'customer';
    document.getElementById('register-form').hidden = tab !== 'register';
    document.getElementById('login-admin-form').hidden = tab !== 'admin';
  }
  function openAuthModal(tab = 'customer') {
    const fv = document.getElementById('auth-forms-view');
    const pv = document.getElementById('customer-profile-view');
    if (state.session.role === 'customer' && tab !== 'admin') {
      const c = state.customers.find(x => x.email === state.session.customerEmail);
      if (c) {
        fv.hidden = true; pv.hidden = false;
        document.getElementById('profile-greeting-name').textContent = c.name;
        document.getElementById('prof-name').value = c.name;
        document.getElementById('prof-email').value = c.email;
        document.getElementById('prof-address').value = c.address || '';
        const myOrders = state.orders.filter(o => o.customerEmail === c.email);
        document.getElementById('customer-orders-history').innerHTML = myOrders.length
          ? `<h4 style="margin:0 0 6px;font-size:0.9rem;">طلباتي السابقة</h4>` + myOrders.map(o => `<div class="audit-row"><span>#${esc(o.id)} — ${esc(fmtPrice(o.total))}</span><span>${esc(o.status)}</span></div>`).join('')
          : '';
        openModal('auth-modal');
        return;
      }
    }
    fv.hidden = false; pv.hidden = true;
    switchAuthTab(tab);
    openModal('auth-modal');
  }

  function refreshAll() {
    applyBrandingAndLang();
    renderProducts();
    renderCart();
    renderWishlist();
  }

  /* ---------- Event Wiring ---------- */
  function initEvents() {
    window.addEventListener('scroll', () => {
      document.getElementById('site-header').classList.toggle('scrolled', window.scrollY > 12);
    }, { passive: true });

    window.addEventListener('hashchange', () => {
      if (location.hash.startsWith('#product/')) {
        openProductPage(location.hash.slice(9));
      } else {
        showView('home');
      }
    });

    document.getElementById('lang-toggle-btn').addEventListener('click', () => {
      state.lang = state.lang === 'ar' ? 'en' : 'ar';
      saveState();
      refreshAll();
      if (currentProductId && !document.getElementById('product-view').hidden) openProductPage(currentProductId);
    });

    // Mobile Nav
    document.getElementById('mobile-menu-btn').addEventListener('click', () => openDrawer('mobile-nav', 'mobile-nav-overlay'));
    document.getElementById('mobile-nav-close').addEventListener('click', () => closeDrawer('mobile-nav', 'mobile-nav-overlay'));
    document.getElementById('mobile-nav-overlay').addEventListener('click', () => closeDrawer('mobile-nav', 'mobile-nav-overlay'));
    document.getElementById('mobile-login-btn').addEventListener('click', () => { closeDrawer('mobile-nav', 'mobile-nav-overlay'); openAuthModal('customer'); });
    document.getElementById('mobile-admin-btn').addEventListener('click', () => { closeDrawer('mobile-nav', 'mobile-nav-overlay'); openAdminManager('overview'); });

    // Search & Price filter
    document.getElementById('search-toggle-btn').addEventListener('click', () => {
      const s = document.getElementById('search-strip'); s.hidden = !s.hidden;
      if (!s.hidden) document.getElementById('search-input').focus();
    });
    document.getElementById('search-close-btn').addEventListener('click', () => {
      document.getElementById('search-strip').hidden = true;
      searchQuery = ''; minPrice = ''; maxPrice = '';
      document.getElementById('search-input').value = '';
      document.getElementById('min-price-input').value = '';
      document.getElementById('max-price-input').value = '';
      renderProducts();
    });
    document.getElementById('search-input').addEventListener('input', e => { searchQuery = e.target.value; renderProducts(); });
    document.getElementById('min-price-input').addEventListener('input', e => { minPrice = e.target.value; renderProducts(); });
    document.getElementById('max-price-input').addEventListener('input', e => { maxPrice = e.target.value; renderProducts(); });
    document.getElementById('sort-select').addEventListener('change', e => { activeSort = e.target.value; renderProducts(); });
    document.getElementById('reset-filters-btn').addEventListener('click', () => {
      activeCategory = 'all'; activeSubCategory = ''; activeSpotlight = 'all';
      searchQuery = ''; minPrice = ''; maxPrice = '';
      renderProducts();
    });

    // Header / Footer buttons
    document.getElementById('cart-btn').addEventListener('click', () => { renderCart(); openDrawer('cart-drawer', 'cart-backdrop'); });
    document.getElementById('fab-cart-btn').addEventListener('click', () => { renderCart(); openDrawer('cart-drawer', 'cart-backdrop'); });
    document.getElementById('cart-close-btn').addEventListener('click', () => closeDrawer('cart-drawer', 'cart-backdrop'));
    document.getElementById('cart-backdrop').addEventListener('click', () => closeDrawer('cart-drawer', 'cart-backdrop'));
    document.getElementById('wishlist-btn').addEventListener('click', () => { renderWishlist(); openDrawer('wishlist-drawer', 'wishlist-backdrop'); });
    document.getElementById('wishlist-close-btn').addEventListener('click', () => closeDrawer('wishlist-drawer', 'wishlist-backdrop'));
    document.getElementById('wishlist-backdrop').addEventListener('click', () => closeDrawer('wishlist-drawer', 'wishlist-backdrop'));
    document.getElementById('account-btn').addEventListener('click', () => state.session.role === 'admin' ? openAdminManager('overview') : openAuthModal('customer'));
    document.getElementById('footer-login-btn').addEventListener('click', () => openAuthModal('customer'));
    document.getElementById('footer-admin-btn').addEventListener('click', () => openAdminManager('overview'));
    document.getElementById('open-admin-inline-link').addEventListener('click', () => openAdminManager('prices'));
    document.getElementById('open-admin-panel-btn').addEventListener('click', () => openAdminManager('overview'));
    document.getElementById('open-manager-from-banner').addEventListener('click', () => openAdminManager('prices'));
    document.getElementById('toggle-inline-edit-btn').addEventListener('click', () => {
      state.session.inlineEdit = !state.session.inlineEdit; editingPriceId = null;
      saveState(); refreshAll();
    });
    document.getElementById('admin-logout-btn').addEventListener('click', () => {
      state.session.role = null; state.session.inlineEdit = false;
      saveState(); refreshAll(); showToast('تم تسجيل الخروج من الإدارة');
    });
    document.getElementById('policy-back-btn').addEventListener('click', () => showView('home'));

    // Global delegated clicks
    document.addEventListener('click', async e => {
      const pol = e.target.closest('[data-open-policy]');
      if (pol) { closeDrawer('mobile-nav', 'mobile-nav-overlay'); openPolicy(pol.dataset.openPolicy); return; }

      const sp = e.target.closest('[data-spotlight]');
      if (sp) {
        activeSpotlight = sp.dataset.spotlight;
        document.querySelectorAll('[data-spotlight]').forEach(b => b.classList.toggle('active', b === sp));
        renderProducts(); return;
      }
      const cat = e.target.closest('[data-category]');
      if (cat) { activeCategory = cat.dataset.category; activeSubCategory = ''; renderProducts(); return; }
      const sub = e.target.closest('[data-subcat]');
      if (sub) { activeSubCategory = sub.dataset.subcat; renderProducts(); return; }

      const closeM = e.target.closest('[data-close-modal]');
      if (closeM) { closeModal(closeM.dataset.closeModal); return; }
      if (e.target.classList.contains('modal-backdrop')) { closeModal(e.target.id); return; }

      const wish = e.target.closest('[data-toggle-wish]');
      if (wish) {
        e.stopPropagation();
        const id = wish.dataset.toggleWish;
        const idx = state.wishlist.indexOf(id);
        if (idx >= 0) state.wishlist.splice(idx, 1); else state.wishlist.push(id);
        saveState(); refreshAll(); showToast(idx >= 0 ? 'أزيلت من المفضلة' : 'أضيفت للمفضلة');
        return;
      }
      const qa = e.target.closest('[data-quick-add]');
      if (qa) { e.stopPropagation(); addToCart(qa.dataset.quickAdd); return; }
      const pc = e.target.closest('[data-pick-color]');
      if (pc) { e.stopPropagation(); selectedColors[pc.dataset.pickColor] = Number(pc.dataset.colorIdx); renderProducts(); return; }
      const se = e.target.closest('[data-start-price-edit]');
      if (se && state.session.role === 'admin' && state.session.inlineEdit) {
        e.stopPropagation(); editingPriceId = se.dataset.startPriceEdit; renderProducts(); return;
      }
      if (e.target.closest('[data-cancel-inline-price]')) { editingPriceId = null; renderProducts(); return; }

      const pdp = e.target.closest('[data-open-pdp]');
      if (pdp) { openProductPage(pdp.dataset.openPdp); return; }
      if (e.target.closest('#pdp-back-btn')) { history.pushState(null, '', '#home'); showView('home'); return; }
      if (e.target.closest('#pdp-main-stage')) { e.target.closest('#pdp-main-stage').classList.toggle('zoomed'); return; }
      const th = e.target.closest('[data-pdp-thumb]');
      if (th) {
        document.querySelectorAll('[data-pdp-thumb]').forEach(b => b.classList.toggle('active', b === th));
        const img = document.getElementById('pdp-main-img');
        img.setAttribute('data-media-ref', th.dataset.pdpThumb);
        img.src = await MEDIA.getMediaUrl(th.dataset.pdpThumb);
        return;
      }
      const pdpColor = e.target.closest('[data-pdp-color]');
      if (pdpColor && currentProductId) {
        selectedColors[currentProductId] = Number(pdpColor.dataset.pdpColor);
        const p = state.products.find(x => x.id === currentProductId);
        document.getElementById('pdp-color-name').textContent = p.colors[selectedColors[currentProductId]].name;
        document.querySelectorAll('[data-pdp-color]').forEach((b, i) => b.classList.toggle('active', i === selectedColors[currentProductId]));
        return;
      }
      const pdpSize = e.target.closest('[data-pdp-size]');
      if (pdpSize && currentProductId) {
        selectedSizes[currentProductId] = Number(pdpSize.dataset.pdpSize);
        document.querySelectorAll('[data-pdp-size]').forEach((b, i) => b.classList.toggle('active', i === selectedSizes[currentProductId]));
        return;
      }
      if (e.target.closest('#pdp-add-btn') && currentProductId) {
        addToCart(currentProductId); openDrawer('cart-drawer', 'cart-backdrop'); return;
      }
      if (e.target.closest('#pdp-open-admin')) { openAdminManager('media'); return; }

      const qtyBtn = e.target.closest('[data-cart-qty]');
      if (qtyBtn) {
        const idx = Number(qtyBtn.dataset.cartQty);
        if (state.cart[idx]) {
          state.cart[idx].qty += Number(qtyBtn.dataset.delta);
          if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
          saveState(); refreshAll();
        }
        return;
      }
      const rem = e.target.closest('[data-cart-remove]');
      if (rem) { state.cart.splice(Number(rem.dataset.cartRemove), 1); saveState(); refreshAll(); return; }

      const delP = e.target.closest('[data-delete-product]');
      if (delP) {
        if (state.products.length <= 1) { showToast('لازم يكون فيه منتج واحد على الأقل'); return; }
        const p = state.products.find(x => x.id === delP.dataset.deleteProduct);
        state.products = state.products.filter(x => x.id !== delP.dataset.deleteProduct);
        logAudit(`حذف منتج: ${p?.name || ''}`); saveState(); renderAdminProducts(); refreshAll();
        return;
      }
      const vis = e.target.closest('[data-toggle-prod-vis]');
      if (vis) {
        const p = state.products.find(x => x.id === vis.dataset.toggleProdVis);
        if (p) {
          p.status = p.status === 'hidden' ? 'active' : 'hidden';
          logAudit(`${p.status === 'hidden' ? 'إخفاء' : 'إظهار'} منتج: ${p.name}`);
          saveState(); renderAdminProducts(); refreshAll();
        }
        return;
      }
      const dup = e.target.closest('[data-dup-prod]');
      if (dup) {
        const p = state.products.find(x => x.id === dup.dataset.dupProd);
        if (p) {
          const copy = { ...deepClone(p), id: 'bag-' + Date.now(), name: p.name + ' (نسخة)', createdAt: Date.now() };
          state.products.unshift(copy);
          logAudit(`نسخ منتج: ${p.name}`); saveState(); renderAdminProducts(); refreshAll();
          showToast('تم نسخ المنتج');
        }
        return;
      }
      const dm = e.target.closest('[data-del-media]');
      if (dm) {
        const ref = `idb://${dm.dataset.delMedia}`;
        state.products.forEach(p => {
          p.images = (p.images || []).filter(x => x !== ref);
          p.videos = (p.videos || []).filter(x => x.ref !== ref);
          p.audios = (p.audios || []).filter(x => x.ref !== ref);
          if (p.image === ref) p.image = p.images[0] || 'images/bag_nora.jpg';
        });
        await MEDIA.deleteMedia(dm.dataset.delMedia);
        logAudit('حذف ملف وسائط'); saveState(); renderMediaManager(); refreshAll();
        return;
      }
      const dc = e.target.closest('[data-del-cat]');
      if (dc) {
        state.categories = state.categories.filter(c => c.slug !== dc.dataset.delCat && c.parent !== dc.dataset.delCat);
        logAudit(`حذف تصنيف: ${dc.dataset.delCat}`); saveState(); renderAdminCatalog(); refreshAll(); return;
      }
      const dcp = e.target.closest('[data-del-coupon]');
      if (dcp) { state.coupons.splice(Number(dcp.dataset.delCoupon), 1); saveState(); renderAdminCatalog(); return; }
    });

    // Inline price edit save
    document.getElementById('product-grid').addEventListener('submit', e => {
      const form = e.target.closest('[data-save-inline-price]');
      if (!form) return;
      e.preventDefault();
      const prod = state.products.find(p => p.id === form.dataset.saveInlinePrice);
      const val = Number(form.elements.newPrice.value);
      if (prod && val > 0) {
        const old = prod.price;
        prod.price = Math.round(val);
        editingPriceId = null;
        logAudit(`تعديل سعر «${prod.name}» من ${old} إلى ${prod.price}`);
        saveState(); refreshAll(); showToast(`تم تحديث السعر إلى ${fmtPrice(prod.price)}`);
      }
    });

    // PDP Review form
    document.getElementById('product-page-content').addEventListener('submit', e => {
      if (e.target.id !== 'pdp-review-form') return;
      e.preventDefault();
      const p = state.products.find(x => x.id === currentProductId);
      if (!p) return;
      p.reviews = p.reviews || [];
      p.reviews.unshift({
        author: document.getElementById('rv-author').value.trim(),
        city: document.getElementById('rv-city').value.trim(),
        rating: Number(document.getElementById('rv-rating').value) || 5,
        text: document.getElementById('rv-text').value.trim(),
        date: new Date().toISOString().slice(0, 10),
      });
      saveState(); openProductPage(p.id); showToast('شكراً لمشاركتك رأيك!');
    });

    // Coupon
    document.getElementById('apply-coupon-btn').addEventListener('click', () => {
      const code = document.getElementById('coupon-input').value.trim().toUpperCase();
      const cp = (state.coupons || []).find(c => c.code.toUpperCase() === code && c.active);
      if (cp) { state.couponApplied = cp.code; saveState(); renderCart(); showToast(`تم تطبيق خصم ${cp.percent}%`); }
      else showToast('كود الخصم غير صالح');
    });

    // Checkout (idempotent against double-clicks)
    document.getElementById('checkout-start-btn').addEventListener('click', () => {
      closeDrawer('cart-drawer', 'cart-backdrop');
      document.getElementById('checkout-form-view').hidden = false;
      document.getElementById('checkout-success-view').hidden = true;
      renderCart(); openModal('checkout-modal');
    });
    document.getElementById('checkout-form').addEventListener('submit', e => {
      e.preventDefault();
      if (isSubmittingOrder || !state.cart.length) return;
      isSubmittingOrder = true;
      const btn = document.getElementById('co-submit-btn');
      btn.disabled = true;
      const totals = calcCartTotals();
      const id = `GH-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
      const items = state.cart.map(i => {
        const p = state.products.find(x => x.id === i.productId);
        if (p) { p.stock = Math.max(0, p.stock - i.qty); p.soldCount = (p.soldCount || 0) + i.qty; }
        return { productId: i.productId, name: p.name, color: i.color, size: i.size, qty: i.qty, price: p.price };
      });
      state.orders.unshift({
        id,
        customerEmail: state.session.customerEmail || '',
        customerName: document.getElementById('co-name').value.trim(),
        phone: document.getElementById('co-phone').value.trim(),
        city: document.getElementById('co-city').value,
        address: document.getElementById('co-address').value.trim(),
        payment: document.getElementById('co-payment').value,
        paymentStatus: 'pending_verification',
        items, ...totals, status: 'جديد', date: new Date().toISOString().slice(0, 10),
      });
      state.cart = []; state.couponApplied = null;
      saveState(); refreshAll();
      e.target.reset();
      document.getElementById('co-order-code').textContent = `#${id}`;
      document.getElementById('checkout-form-view').hidden = true;
      document.getElementById('checkout-success-view').hidden = false;
      setTimeout(() => { isSubmittingOrder = false; btn.disabled = false; }, 1200);
    });

    document.getElementById('newsletter-form').addEventListener('submit', e => {
      e.preventDefault(); e.target.reset(); showToast('نوّرتي قائمة غُرزة الشهرية');
    });

    // Auth Modal
    document.querySelectorAll('[data-auth-tab]').forEach(b => b.addEventListener('click', () => switchAuthTab(b.dataset.authTab)));
    document.querySelectorAll('[data-toggle-pw]').forEach(b => b.addEventListener('click', () => {
      const inp = document.getElementById(b.dataset.togglePw);
      inp.type = inp.type === 'password' ? 'text' : 'password';
      b.textContent = inp.type === 'password' ? 'إظهار' : 'إخفاء';
    }));
    document.getElementById('google-oauth-btn').addEventListener('click', () => {
      showToast('تسجيل Google OAuth يتطلب تفعيل مزود الهوية (راجع backend/README.md)');
    });
    document.getElementById('fill-demo-btn').addEventListener('click', () => {
      document.getElementById('admin-login-email').value = state.adminCreds.email;
      document.getElementById('admin-login-password').value = state.adminCreds.password;
    });
    document.getElementById('forgot-pw-btn').addEventListener('click', () => {
      showToast('استعادة كلمة المرور بالبريد تتطلب ربط الخادم (راجع backend/README.md)');
    });

    document.getElementById('register-form').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('reg-name').value.trim();
      const email = document.getElementById('reg-email').value.trim().toLowerCase();
      const password = document.getElementById('reg-password').value;
      const err = document.getElementById('reg-error');
      if (state.customers.some(c => c.email === email)) { err.textContent = 'الإيميل مسجل بالفعل.'; err.hidden = false; return; }
      state.customers.push({ name, email, password, address: '' });
      state.session.role = 'customer'; state.session.customerEmail = email;
      saveState(); refreshAll(); closeModal('auth-modal'); showToast(`أهلاً يا ${name}`);
    });

    document.getElementById('login-customer-form').addEventListener('submit', e => {
      e.preventDefault();
      const email = document.getElementById('cust-email').value.trim().toLowerCase();
      const pw = document.getElementById('cust-password').value.trim();
      const err = document.getElementById('cust-login-error');
      if (email === state.adminCreds.email.toLowerCase() && pw === state.adminCreds.password) {
        state.session.role = 'admin'; state.session.inlineEdit = true;
        saveState(); refreshAll(); closeModal('auth-modal'); openAdminManager('overview'); return;
      }
      const c = state.customers.find(x => x.email === email && x.password === pw);
      if (!c) { err.textContent = 'بيانات الدخول غير صحيحة.'; err.hidden = false; return; }
      state.session.role = 'customer'; state.session.customerEmail = c.email;
      saveState(); refreshAll(); closeModal('auth-modal'); showToast(`أهلاً بعودتك يا ${c.name}`);
    });

    document.getElementById('profile-edit-form').addEventListener('submit', e => {
      e.preventDefault();
      const c = state.customers.find(x => x.email === state.session.customerEmail);
      if (!c) return;
      c.name = document.getElementById('prof-name').value.trim();
      c.email = document.getElementById('prof-email').value.trim().toLowerCase();
      c.address = document.getElementById('prof-address').value.trim();
      const npw = document.getElementById('prof-new-pw').value;
      if (npw.length >= 6) c.password = npw;
      state.session.customerEmail = c.email;
      saveState(); refreshAll(); closeModal('auth-modal'); showToast('تم تحديث بياناتك');
    });
    document.getElementById('customer-logout-btn').addEventListener('click', () => {
      state.session.role = null; state.session.customerEmail = null;
      saveState(); refreshAll(); closeModal('auth-modal'); showToast('تم تسجيل الخروج');
    });

    function handleAdminLogin() {
      const email = document.getElementById('admin-login-email').value.trim().toLowerCase();
      const pw = document.getElementById('admin-login-password').value.trim();
      const err = document.getElementById('admin-login-error');
      if (email !== state.adminCreds.email.toLowerCase() || pw !== state.adminCreds.password) {
        err.textContent = 'بيانات الإدارة غير مطابقة.'; err.hidden = false; return;
      }
      err.hidden = true; state.session.role = 'admin'; state.session.inlineEdit = true;
      logAudit('تسجيل دخول لوحة الإدارة');
      saveState(); refreshAll(); closeModal('auth-modal'); openAdminManager('overview');
    }
    document.getElementById('admin-login-submit-btn').addEventListener('click', handleAdminLogin);
    document.getElementById('login-admin-form').addEventListener('submit', e => { e.preventDefault(); handleAdminLogin(); });

    // Admin Tabs & Actions
    document.querySelectorAll('[data-admin-tab]').forEach(b => b.addEventListener('click', () => switchAdminTab(b.dataset.adminTab)));
    document.getElementById('admin-prod-search').addEventListener('input', e => { adminProdSearch = e.target.value; renderAdminProducts(); });

    document.getElementById('admin-products-list').addEventListener('submit', e => {
      const f = e.target.closest('[data-admin-prod-form]');
      if (!f) return;
      e.preventDefault();
      const p = state.products.find(x => x.id === f.dataset.adminProdForm);
      if (!p) return;
      p.name = f.elements.name.value.trim();
      p.price = Math.max(1, Math.round(Number(f.elements.price.value) || p.price));
      p.oldPrice = Math.max(0, Math.round(Number(f.elements.oldPrice.value) || 0));
      p.stock = Math.max(0, Math.round(Number(f.elements.stock.value) || 0));
      logAudit(`تحديث بيانات «${p.name}» (${p.price})`);
      saveState(); refreshAll(); showToast(`تم حفظ «${p.name}»`);
    });

    // Change Image on existing product (stored cleanly in IndexedDB!)
    document.getElementById('admin-products-list').addEventListener('change', async e => {
      const inp = e.target.closest('[data-change-product-image]');
      if (!inp || !inp.files || !inp.files[0]) return;
      const p = state.products.find(x => x.id === inp.dataset.changeProductImage);
      if (!p) return;
      try {
        const rec = await MEDIA.saveMedia(inp.files[0], p.id);
        p.image = rec.ref;
        p.images = [rec.ref, ...(p.images || []).filter(x => x !== rec.ref)];
        logAudit(`تغيير صورة «${p.name}»`);
        saveState(); renderAdminProducts(); refreshAll(); showToast(`تم تغيير صورة «${p.name}»`);
      } catch (err) { showToast(err.message); }
    });

    // New Product Form
    let newProdImgRef = '';
    const npPreview = document.getElementById('np-image-preview');
    const npSel = document.getElementById('np-image');
    npSel.addEventListener('change', () => { if (!newProdImgRef) npPreview.src = npSel.value; });
    document.getElementById('add-product-toggle-btn').addEventListener('click', () => {
      const f = document.getElementById('new-product-form'); f.hidden = !f.hidden;
    });
    document.getElementById('cancel-new-product-btn').addEventListener('click', () => {
      document.getElementById('new-product-form').hidden = true;
    });
    document.getElementById('np-image-file').addEventListener('change', async e => {
      const file = e.target.files?.[0]; if (!file) return;
      try {
        const rec = await MEDIA.saveMedia(file, '');
        newProdImgRef = rec.ref;
        npPreview.src = rec.url;
        showToast('تم حفظ الصورة في مكتبة الوسائط');
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('new-product-form').addEventListener('submit', e => {
      e.preventDefault();
      const catSlug = document.getElementById('np-cat').value;
      const catObj = state.categories.find(c => c.slug === catSlug);
      const p = {
        id: 'bag-' + Date.now(),
        name: document.getElementById('np-name').value.trim(),
        category: catObj?.parent || catSlug,
        subCategory: catObj?.parent ? catSlug : '',
        categoryLabel: catObj?.nameAr || 'تشكيلة',
        price: Math.max(1, Math.round(Number(document.getElementById('np-price').value))),
        oldPrice: Math.max(0, Math.round(Number(document.getElementById('np-old-price').value) || 0)),
        stock: Math.max(0, Math.round(Number(document.getElementById('np-stock').value) || 0)),
        soldCount: 0,
        status: 'active',
        isNew: document.getElementById('np-new').checked,
        isFeatured: document.getElementById('np-featured').checked,
        isBestSeller: false,
        showOnHome: document.getElementById('np-home').checked,
        sortOrder: 0,
        tag: 'جديد', tagTone: 'accent',
        material: document.getElementById('np-material').value.trim(),
        dimensions: 'حسب الموديل', hours: '15 ساعة شغل يدوي', lining: 'كتان طبيعي',
        sizes: document.getElementById('np-sizes').value.split(',').map(s => s.trim()).filter(Boolean),
        desc: document.getElementById('np-desc').value.trim(),
        image: newProdImgRef || npSel.value,
        images: [newProdImgRef || npSel.value],
        videos: [], audios: [], reviews: [],
        colors: [{ name: 'كريمي', hex: '#E8E1D3' }, { name: 'شوكولاتة', hex: '#482522' }],
        createdAt: Date.now(),
      };
      state.products.unshift(p);
      logAudit(`إضافة منتج جديد: ${p.name}`);
      newProdImgRef = ''; e.target.reset(); npPreview.src = npSel.value; e.target.hidden = true;
      saveState(); renderAdminProducts(); refreshAll(); showToast(`تمت إضافة «${p.name}»`);
    });

    // CSV Bulk Import / Formula-Safe Export
    document.getElementById('csv-export-btn').addEventListener('click', () => {
      const header = ['name', 'category', 'price', 'oldPrice', 'stock', 'material', 'desc'].join(',');
      const rows = state.products.map(p => [p.name, p.category, p.price, p.oldPrice || 0, p.stock, p.material, p.desc].map(csvSafe).join(','));
      const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'ghurza-products.csv'; a.click();
      showToast('تم تصدير ملف CSV');
    });
    document.getElementById('csv-import-input').addEventListener('change', e => {
      const file = e.target.files?.[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        const lines = String(ev.target.result || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
        let added = 0;
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map(c => c.replace(/^"|"$/g, '').trim());
          if (!cols[0] || isNaN(Number(cols[2]))) continue;
          state.products.unshift({
            id: `csv-${Date.now()}-${i}`, name: cols[0], category: cols[1] || 'tote',
            categoryLabel: cols[1] || 'توت باج', price: Math.max(1, Math.round(Number(cols[2]))),
            oldPrice: Math.max(0, Math.round(Number(cols[3]) || 0)), stock: Math.max(0, Math.round(Number(cols[4]) || 5)),
            material: cols[5] || 'قطن مصري', desc: cols[6] || 'منتج مضاف عبر CSV',
            image: 'images/bag_nora.jpg', images: ['images/bag_nora.jpg'], videos: [], audios: [], reviews: [],
            sizes: ['مقاس قياسي'], colors: [{ name: 'كريمي', hex: '#E8E1D3' }], status: 'active', isNew: true, createdAt: Date.now(),
          });
          added++;
        }
        logAudit(`استيراد CSV (${added} منتج)`); saveState(); renderAdminProducts(); refreshAll();
        showToast(`تم استيراد ${added} منتج بنجاح`);
      };
      reader.readAsText(file, 'utf-8');
    });

    // Media Manager Multi-File Upload (Images / Video MP4 & WebM / Audio)
    document.getElementById('media-manager-upload').addEventListener('change', async e => {
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      const prodId = document.getElementById('media-link-product').value;
      const prod = state.products.find(p => p.id === prodId);
      let okCount = 0;
      for (const file of files) {
        try {
          const rec = await MEDIA.saveMedia(file, prodId);
          if (prod) {
            if (rec.kind === 'image') { prod.images = [...(prod.images || []), rec.ref]; }
            else if (rec.kind === 'video') { prod.videos = [...(prod.videos || []), { ref: rec.ref, title: rec.name, poster: prod.image }]; }
            else if (rec.kind === 'audio') { prod.audios = [...(prod.audios || []), { ref: rec.ref, title: rec.name }]; }
          }
          okCount++;
        } catch (err) { showToast(err.message); }
      }
      logAudit(`رفع ${okCount} ملف وسائط`);
      saveState(); e.target.value = ''; renderMediaManager(); refreshAll();
      showToast(`تم رفع ${okCount} ملف وحفظه في مكتبة الوسائط`);
    });

    // Orders / Categories / Coupons / Staff / Settings / Credentials
    document.getElementById('admin-orders-list').addEventListener('change', e => {
      const sel = e.target.closest('[data-order-status]'); if (!sel) return;
      const o = state.orders[Number(sel.dataset.orderStatus)];
      o.status = sel.value; logAudit(`تغيير حالة طلب #${o.id} إلى ${o.status}`); saveState();
    });
    document.getElementById('add-cat-form').addEventListener('submit', e => {
      e.preventDefault();
      const nameAr = document.getElementById('cat-name-ar').value.trim();
      const parent = document.getElementById('cat-parent').value || null;
      state.categories.push({ id: 'c-' + Date.now(), slug: 'cat-' + Date.now(), nameAr, nameEn: nameAr, parent });
      logAudit(`إضافة تصنيف: ${nameAr}`); saveState(); e.target.reset(); renderAdminCatalog(); refreshAll();
    });
    document.getElementById('add-coupon-form').addEventListener('submit', e => {
      e.preventDefault();
      state.coupons.push({ code: document.getElementById('cp-code').value.trim().toUpperCase(), percent: Number(document.getElementById('cp-pct').value), minOrder: Number(document.getElementById('cp-min').value) || 0, active: true, uses: 0 });
      saveState(); e.target.reset(); renderAdminCatalog(); showToast('تمت إضافة الكوبون');
    });
    document.getElementById('add-staff-form').addEventListener('submit', e => {
      e.preventDefault();
      state.staff.push({ id: 'st-' + Date.now(), name: document.getElementById('st-name').value.trim(), email: document.getElementById('st-email').value.trim(), role: document.getElementById('st-role').value });
      logAudit('إضافة صلاحية موظف'); saveState(); e.target.reset(); renderAdminTeam();
    });

    // Hero & Story images stored in IndexedDB
    document.getElementById('set-hero-file').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const rec = await MEDIA.saveMedia(f, '');
        state.settings.heroImage = rec.ref; saveState(); populateSettingsForm(); applyBrandingAndLang();
        logAudit('تحديث صورة البانر الرئيسي'); showToast('تم تحديث صورة البانر');
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('reset-hero-img-btn').addEventListener('click', () => {
      state.settings.heroImage = ''; saveState(); populateSettingsForm(); applyBrandingAndLang();
    });
    document.getElementById('set-story-file').addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const rec = await MEDIA.saveMedia(f, '');
        state.settings.storyImage = rec.ref; saveState(); populateSettingsForm(); applyBrandingAndLang();
        logAudit('تحديث صورة حكايتنا وشاشة الدخول'); showToast('تم تحديث صورة الورشة');
      } catch (err) { showToast(err.message); }
    });
    document.getElementById('reset-story-img-btn').addEventListener('click', () => {
      state.settings.storyImage = ''; saveState(); populateSettingsForm(); applyBrandingAndLang();
    });

    document.getElementById('store-settings-form').addEventListener('submit', e => {
      e.preventDefault();
      Object.assign(state.settings, {
        brandAr: document.getElementById('set-brand-ar').value.trim() || 'غُرزة',
        brandEn: document.getElementById('set-brand-en').value.trim(),
        announcement: document.getElementById('set-announcement').value.trim(),
        heroTitle: document.getElementById('set-hero-title').value.trim(),
        heroSubtitle: document.getElementById('set-hero-subtitle').value.trim(),
        currency: document.getElementById('set-currency').value,
        shippingFee: Math.max(0, Number(document.getElementById('set-shipping').value) || 0),
        freeShippingThreshold: Math.max(0, Number(document.getElementById('set-free-ship').value) || 0),
        whatsapp: document.getElementById('set-whatsapp').value.trim(),
        instagram: document.getElementById('set-instagram').value.trim(),
        location: document.getElementById('set-location').value.trim(),
      });
      logAudit('تحديث إعدادات المتجر'); saveState(); refreshAll(); showToast('تم حفظ الإعدادات');
    });

    document.getElementById('credentials-form').addEventListener('submit', e => {
      e.preventDefault();
      state.adminCreds.name = document.getElementById('cred-name').value.trim();
      state.adminCreds.email = document.getElementById('cred-email').value.trim().toLowerCase();
      state.adminCreds.password = document.getElementById('cred-password').value;
      state.adminCreds.customized = true;
      state.settings.authTitle = document.getElementById('cred-auth-title').value.trim();
      state.settings.authSubtitle = document.getElementById('cred-auth-sub').value.trim();
      state.settings.authQuote = document.getElementById('cred-auth-quote').value.trim();
      logAudit('تحديث بيانات دخول الإدارة'); saveState(); refreshAll(); renderAdminAudit();
      showToast('تم تحديث بيانات الدخول');
    });

    document.getElementById('reset-all-btn').addEventListener('click', () => {
      state = deepClone(DEFAULT_STATE);
      state.session.role = 'admin';
      saveState(); refreshAll(); switchAdminTab('overview'); showToast('تمت استعادة البيانات الافتراضية');
    });
  }

  initEvents();
  refreshAll();
  if (location.hash.startsWith('#product/')) openProductPage(location.hash.slice(9));
})();
