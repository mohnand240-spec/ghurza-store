(() => {
  'use strict';

  const { STORAGE_KEY, DEFAULT_STATE } = window.GHURZA_CONFIG;
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return deepClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...deepClone(DEFAULT_STATE),
        ...parsed,
        settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
        adminCreds: { ...DEFAULT_STATE.adminCreds, ...(parsed.adminCreds || {}) },
        session: { ...DEFAULT_STATE.session, ...(parsed.session || {}) },
      };
    } catch {
      return deepClone(DEFAULT_STATE);
    }
  }

  let state = loadState();
  let activeCategory = 'all';
  let activeSort = 'featured';
  let searchQuery = '';
  let selectedColors = {};
  let editingPriceId = null;

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      showToast('امتلأت مساحة حفظ المتصفح — جرّبي صورة أصغر أو ارفعيها في مجلد images على GitHub');
      return false;
    }
  }

  function compressImageFile(file, maxW, quality, callback) {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      showToast('اختاري ملف صورة صحيح (JPG أو PNG أو WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        callback(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => showToast('تعذّر قراءة الصورة، جرّبي صورة تانية');
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(value) {
    const num = Number(value) || 0;
    return `${num.toLocaleString('en-US')} ${state.settings.currency}`;
  }

  let toastTimer;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  const CATEGORY_LABELS = {
    tote: 'توت باج',
    shoulder: 'كتف وهوبو',
    crossbody: 'كروس',
    bucket: 'باكيت',
    custom: 'طلب خاص',
  };

  /* ---------- Apply Brand / Settings / Session ---------- */
  function applyBranding() {
    const s = state.settings;
    document.title = `${s.brandAr} — حقائب كروشيه مشغولة باليد`;
    document.getElementById('brand-name-display').textContent = s.brandAr;
    document.getElementById('brand-sub-display').textContent = s.brandEn;
    document.getElementById('footer-brand-name').textContent = s.brandAr;
    document.getElementById('footer-copy-brand').textContent = s.brandAr;
    document.getElementById('announcement-text').textContent = s.announcement;
    document.getElementById('hero-kicker').textContent = s.heroKicker;
    document.getElementById('hero-title').innerHTML = esc(s.heroTitle).replace(/\n/g, '<br />');
    document.getElementById('hero-subtitle').textContent = s.heroSubtitle;
    const heroImgEl = document.getElementById('hero-img-el');
    if (heroImgEl && s.heroImage) heroImgEl.src = s.heroImage;
    else if (heroImgEl) heroImgEl.src = 'images/hero.jpg';
    const storyImgEl = document.getElementById('story-img-el');
    if (storyImgEl && s.storyImage) storyImgEl.src = s.storyImage;
    else if (storyImgEl) storyImgEl.src = 'images/atelier.jpg';
    const authVisualImg = document.getElementById('auth-visual-img');
    if (authVisualImg && s.storyImage) authVisualImg.src = s.storyImage;
    else if (authVisualImg) authVisualImg.src = 'images/atelier.jpg';
    document.getElementById('footer-whatsapp').innerHTML = `واتساب: <span dir="ltr" class="bidi-ltr">${esc(s.whatsapp)}</span>`;
    document.getElementById('footer-instagram').innerHTML = `إنستجرام: <span dir="ltr" class="bidi-ltr">${esc(s.instagram)}</span>`;
    document.getElementById('footer-location').textContent = s.location;

    // Editable Auth modal copy
    document.getElementById('auth-modal-title').textContent = s.authTitle;
    document.getElementById('auth-modal-subtitle').textContent = s.authSubtitle;
    document.getElementById('auth-visual-quote').textContent = s.authQuote;
    document.getElementById('auth-visual-brand').textContent = s.brandAr;

    // Demo cred hint reflects live state
    const hintBox = document.getElementById('demo-cred-box');
    if (state.adminCreds.customized) {
      hintBox.querySelector('.demo-cred-title').textContent = 'تم تخصيص بيانات دخول الإدارة بنجاح';
      document.getElementById('demo-email-hint').textContent = state.adminCreds.email;
      document.getElementById('demo-pw-hint').textContent = '••••••';
      document.getElementById('fill-demo-btn').hidden = true;
    } else {
      hintBox.querySelector('.demo-cred-title').textContent = 'بيانات الدخول الافتراضية (تقدري تعدّليها بعد الدخول)';
      document.getElementById('demo-email-hint').textContent = state.adminCreds.email;
      document.getElementById('demo-pw-hint').textContent = state.adminCreds.password;
      document.getElementById('fill-demo-btn').hidden = false;
    }

    // Admin bar & account label
    const isAdmin = state.session.role === 'admin';
    const isCustomer = state.session.role === 'customer';
    document.getElementById('admin-bar').hidden = !isAdmin;
    document.getElementById('admin-bar-name').textContent = state.adminCreds.name || 'مريم';
    document.getElementById('inline-edit-banner').hidden = !(isAdmin && state.session.inlineEdit);

    const toggleBtn = document.getElementById('toggle-inline-edit-btn');
    toggleBtn.classList.toggle('active', Boolean(isAdmin && state.session.inlineEdit));
    document.getElementById('toggle-inline-edit-label').textContent = state.session.inlineEdit
      ? 'إيقاف تعديل الأسعار'
      : 'تعديل الأسعار مباشرة';

    const accountLabel = document.getElementById('account-label');
    if (isAdmin) {
      accountLabel.textContent = 'الإدارة';
    } else if (isCustomer) {
      const cust = state.customers.find(c => c.email === state.session.customerEmail);
      accountLabel.textContent = cust ? cust.name.split(' ')[0] : 'حسابي';
    } else {
      accountLabel.textContent = 'دخول';
    }

    // Badges
    const cartQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
    const cartCountEl = document.getElementById('cart-count');
    cartCountEl.textContent = cartQty;
    cartCountEl.hidden = cartQty === 0;
    document.getElementById('drawer-cart-count').textContent = `(${cartQty})`;

    const wishCountEl = document.getElementById('wishlist-count');
    wishCountEl.textContent = state.wishlist.length;
    wishCountEl.hidden = state.wishlist.length === 0;

    document.getElementById('orders-badge').textContent = state.orders.length;
  }

  /* ---------- Render Products Grid ---------- */
  function getFilteredProducts() {
    let list = state.products.slice();
    if (activeCategory !== 'all') {
      list = list.filter(p => p.category === activeCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.desc.toLowerCase().includes(q) ||
        p.material.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        (p.colors || []).some(c => c.name.toLowerCase().includes(q))
      );
    }
    if (activeSort === 'price-asc') list.sort((a, b) => a.price - b.price);
    else if (activeSort === 'price-desc') list.sort((a, b) => b.price - a.price);
    else if (activeSort === 'newest') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    else list.sort((a, b) => (a.featured || 99) - (b.featured || 99));
    return list;
  }

  function renderProducts() {
    const grid = document.getElementById('product-grid');
    const empty = document.getElementById('empty-state');
    const list = getFilteredProducts();
    const isInlineEdit = state.session.role === 'admin' && state.session.inlineEdit;

    document.getElementById('results-count').textContent =
      list.length === 1 ? 'قطعة واحدة' : list.length === 2 ? 'قطعتان' : `${list.length} قطع`;

    if (!list.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    grid.innerHTML = list.map(p => {
      const saved = state.wishlist.includes(p.id);
      const colors = p.colors && p.colors.length ? p.colors : [{ name: 'كريمي', hex: '#EDE4D6' }];
      const chosenIdx = selectedColors[p.id] ?? 0;
      const isEditingThis = isInlineEdit && editingPriceId === p.id;

      return `
        <article class="product-card" data-id="${esc(p.id)}">
          <div class="product-media" data-open-product="${esc(p.id)}">
            <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />
            ${p.tag ? `<span class="product-tag ${p.tagTone === 'sage' ? 'sage' : ''}">${esc(p.tag)}</span>` : ''}
            <button type="button" class="wish-float ${saved ? 'saved' : ''}" data-toggle-wish="${esc(p.id)}" aria-label="${saved ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="${saved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6"><path d="M12 20.5s-7.5-4.7-9.2-9.1C1.4 7.8 3.6 4.5 7 4.5c2 0 3.5 1.1 5 2.9 1.5-1.8 3-2.9 5-2.9 3.4 0 5.6 3.3 4.2 6.9-1.7 4.4-9.2 9.1-9.2 9.1Z"/></svg>
            </button>
            <button type="button" class="quick-add-btn" data-quick-add="${esc(p.id)}">أضيفي إلى الحقيبة</button>
          </div>
          <div class="product-info">
            <div class="product-top-row">
              <h3 class="product-name" data-open-product="${esc(p.id)}">${esc(p.name)}</h3>
              <div class="price-wrap">
                ${p.oldPrice && p.oldPrice > p.price ? `<span class="price-old">${esc(formatPrice(p.oldPrice))}</span>` : ''}
                <span class="price-current" ${isInlineEdit ? `data-start-price-edit="${esc(p.id)}" style="cursor:pointer;text-decoration:underline;text-decoration-style:dashed;text-underline-offset:4px;"` : ''}>${esc(formatPrice(p.price))}</span>
              </div>
            </div>
            <p class="product-meta">${esc(p.categoryLabel)} · ${esc(colors[chosenIdx]?.name || colors[0].name)}</p>
            <div class="product-bottom-row">
              <div class="swatches">
                ${colors.map((c, idx) => `
                  <button type="button" class="swatch ${idx === chosenIdx ? 'active' : ''}" style="background:${esc(c.hex)}" title="${esc(c.name)}" data-pick-color="${esc(p.id)}" data-color-idx="${idx}" aria-label="${esc(c.name)}"></button>
                `).join('')}
              </div>
              ${isInlineEdit ? `
                <button type="button" class="inline-edit-trigger" data-start-price-edit="${esc(p.id)}">تعديل السعر</button>
              ` : `
                <span class="product-meta">${p.stock > 0 ? `متاح (${p.stock})` : 'نفذت الكمية'}</span>
              `}
            </div>
            ${isEditingThis ? `
              <form class="inline-price-editor" data-save-inline-price="${esc(p.id)}">
                <input type="number" name="newPrice" min="1" value="${esc(p.price)}" aria-label="السعر الجديد" autofocus />
                <button type="submit" class="inline-save-btn">حفظ</button>
                <button type="button" class="inline-cancel-btn" data-cancel-inline-price>إلغاء</button>
              </form>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');
  }

  /* ---------- Product Detail Modal ---------- */
  function openProductModal(id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    const colors = p.colors && p.colors.length ? p.colors : [{ name: 'كريمي', hex: '#EDE4D6' }];
    const chosenIdx = selectedColors[p.id] ?? 0;
    const isAdmin = state.session.role === 'admin';
    const body = document.getElementById('product-detail-body');

    body.innerHTML = `
      <div class="pd-media">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" />
      </div>
      <div class="pd-copy">
        <span class="section-eyebrow">${esc(p.categoryLabel)}${p.tag ? ` · ${esc(p.tag)}` : ''}</span>
        <h2 id="pd-title" class="pd-title">${esc(p.name)}</h2>
        <div class="pd-price-row">
          <span class="pd-price">${esc(formatPrice(p.price))}</span>
          ${p.oldPrice && p.oldPrice > p.price ? `<span class="price-old">${esc(formatPrice(p.oldPrice))}</span>` : ''}
        </div>
        <p class="pd-desc">${esc(p.desc)}</p>
        <div>
          <span class="pd-color-label">اللون المختار: <strong id="pd-color-name">${esc(colors[chosenIdx]?.name || colors[0].name)}</strong></span>
          <div class="swatches" style="margin-top:8px;">
            ${colors.map((c, idx) => `
              <button type="button" class="swatch ${idx === chosenIdx ? 'active' : ''}" style="width:20px;height:20px;background:${esc(c.hex)}" data-pd-color="${idx}" data-pd-id="${esc(p.id)}" title="${esc(c.name)}" aria-label="${esc(c.name)}"></button>
            `).join('')}
          </div>
        </div>
        <div class="pd-specs">
          <div><span class="pd-spec-label">الخامة</span><strong>${esc(p.material)}</strong></div>
          <div><span class="pd-spec-label">المقاس</span><strong>${esc(p.dimensions)}</strong></div>
          <div><span class="pd-spec-label">البطانة</span><strong>${esc(p.lining)}</strong></div>
          <div><span class="pd-spec-label">مدة الشغل</span><strong>${esc(p.hours)}</strong></div>
        </div>
        <div class="pd-actions">
          <button type="button" class="btn btn-primary" style="flex:1;" id="pd-add-btn" data-id="${esc(p.id)}">أضيفي إلى الحقيبة</button>
          ${isAdmin ? `<button type="button" class="btn btn-outline" id="pd-admin-edit-btn">تعديل السعر</button>` : ''}
        </div>
      </div>
    `;

    openModal('product-modal');
  }

  /* ---------- Cart Logic ---------- */
  function addToCart(id, qty = 1) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    const colors = p.colors && p.colors.length ? p.colors : [{ name: 'كريمي', hex: '#EDE4D6' }];
    const colorName = colors[selectedColors[id] ?? 0]?.name || colors[0].name;
    const existing = state.cart.find(item => item.productId === id && item.color === colorName);
    if (existing) existing.qty += qty;
    else state.cart.push({ productId: id, color: colorName, qty });
    saveState();
    applyBranding();
    renderCart();
    showToast(`أضفنا «${p.name}» إلى حقيبتك`);
  }

  function calcCartTotals() {
    let subtotal = 0;
    for (const item of state.cart) {
      const p = state.products.find(x => x.id === item.productId);
      if (p) subtotal += Number(p.price) * item.qty;
    }
    const discount = state.couponApplied ? Math.round(subtotal * (Number(state.settings.couponPercent) || 0) / 100) : 0;
    const afterDiscount = Math.max(0, subtotal - discount);
    const freeAt = Number(state.settings.freeShippingThreshold) || 0;
    const shipping = state.cart.length === 0 || (freeAt > 0 && afterDiscount >= freeAt)
      ? 0
      : Number(state.settings.shippingFee) || 0;
    return { subtotal, discount, shipping, total: afterDiscount + shipping, freeAt, afterDiscount };
  }

  function renderCart() {
    const body = document.getElementById('cart-items-body');
    const foot = document.getElementById('cart-foot');
    const progText = document.getElementById('shipping-progress-text');
    const progFill = document.getElementById('shipping-progress-fill');

    const { subtotal, discount, shipping, total, freeAt, afterDiscount } = calcCartTotals();
    if (freeAt > 0) {
      const remaining = Math.max(0, freeAt - afterDiscount);
      const pct = Math.min(100, (afterDiscount / freeAt) * 100);
      progFill.style.width = `${pct}%`;
      progText.textContent = remaining === 0
        ? 'طلبك مؤهل للشحن المجاني'
        : `أضيفي منتجات بقيمة ${formatPrice(remaining)} للحصول على شحن مجاني`;
    }

    const validItems = state.cart.filter(item => state.products.some(p => p.id === item.productId));
    if (validItems.length !== state.cart.length) {
      state.cart = validItems;
      saveState();
    }

    if (!validItems.length) {
      body.innerHTML = `<div class="drawer-empty"><p>حقيبتك فاضية حالياً.</p><p>اختاري قطعة مفضّلة من التشكيلة.</p></div>`;
      foot.hidden = true;
      return;
    }
    foot.hidden = false;

    body.innerHTML = validItems.map((item, idx) => {
      const p = state.products.find(x => x.id === item.productId);
      return `
        <div class="cart-item">
          <img src="${esc(p.image)}" alt="${esc(p.name)}" />
          <div class="cart-item-info">
            <div>
              <div class="cart-item-top">
                <h4>${esc(p.name)}</h4>
                <span>${esc(formatPrice(p.price * item.qty))}</span>
              </div>
              <div class="cart-item-sub">اللون: ${esc(item.color)} · ${esc(formatPrice(p.price))} للقطعة</div>
            </div>
            <div class="cart-item-bottom">
              <div class="qty-control">
                <button type="button" data-cart-qty="${idx}" data-delta="-1" aria-label="تقليل">−</button>
                <span>${item.qty}</span>
                <button type="button" data-cart-qty="${idx}" data-delta="1" aria-label="زيادة">+</button>
              </div>
              <button type="button" class="remove-btn" data-cart-remove="${idx}">إزالة</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    document.getElementById('cart-subtotal').textContent = formatPrice(subtotal);
    const discRow = document.getElementById('cart-discount-row');
    discRow.hidden = discount <= 0;
    document.getElementById('cart-discount').textContent = `-${formatPrice(discount)}`;
    document.getElementById('cart-shipping').textContent = shipping === 0 ? 'مجاني' : formatPrice(shipping);
    document.getElementById('cart-total').textContent = formatPrice(total);
    document.getElementById('co-total').textContent = formatPrice(total);
  }

  function renderWishlist() {
    const body = document.getElementById('wishlist-items-body');
    const items = state.wishlist
      .map(id => state.products.find(p => p.id === id))
      .filter(Boolean);

    if (!items.length) {
      body.innerHTML = `<div class="drawer-empty"><p>لسه مضفتيش قطع للمفضلة.</p></div>`;
      return;
    }

    body.innerHTML = items.map(p => `
      <div class="cart-item">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" />
        <div class="cart-item-info">
          <div class="cart-item-top">
            <h4>${esc(p.name)}</h4>
            <span>${esc(formatPrice(p.price))}</span>
          </div>
          <div class="cart-item-bottom">
            <button type="button" class="btn btn-primary btn-sm" data-quick-add="${esc(p.id)}">نقل للحقيبة</button>
            <button type="button" class="remove-btn" data-toggle-wish="${esc(p.id)}">إزالة</button>
          </div>
        </div>
      </div>
    `).join('');
  }

  /* ---------- Admin Store Manager Rendering ---------- */
  function renderAdminProducts() {
    const listEl = document.getElementById('admin-products-list');
    listEl.innerHTML = state.products.map(p => `
      <form class="admin-prod-row" data-admin-prod-form="${esc(p.id)}">
        <div class="admin-prod-thumb">
          <img src="${esc(p.image)}" alt="${esc(p.name)}" />
          <label class="change-photo-btn">تغيير الصورة
            <input type="file" accept="image/*" hidden data-change-product-image="${esc(p.id)}" />
          </label>
        </div>
        <label>اسم الحقيبة
          <input type="text" name="name" value="${esc(p.name)}" required />
        </label>
        <label>السعر (${esc(state.settings.currency)})
          <input type="number" name="price" min="1" value="${esc(p.price)}" required />
        </label>
        <label>قبل الخصم
          <input type="number" name="oldPrice" min="0" value="${esc(p.oldPrice || 0)}" />
        </label>
        <label>المخزون
          <input type="number" name="stock" min="0" value="${esc(p.stock)}" />
        </label>
        <div class="admin-row-actions">
          <button type="submit" class="btn btn-primary btn-sm">حفظ</button>
          <button type="button" class="btn btn-outline btn-sm" data-delete-product="${esc(p.id)}" aria-label="حذف">حذف</button>
        </div>
      </form>
    `).join('');
  }

  function renderAdminOrders() {
    const wrap = document.getElementById('admin-orders-list');
    if (!state.orders.length) {
      wrap.innerHTML = `<div class="drawer-empty">لسه مفيش طلبات مسجلة.</div>`;
      return;
    }
    wrap.innerHTML = state.orders.map((o, idx) => `
      <div class="order-card">
        <div>
          <h4>طلب #${esc(o.id)} — ${esc(o.customerName)}</h4>
          <div class="order-meta">${esc(o.phone)} · ${esc(o.city)} (${esc(o.address)}) · ${esc(o.payment)}</div>
          <div class="order-meta" style="margin-top:4px;">
            ${o.items.map(i => `${esc(i.name)} (${esc(i.color)}) × ${i.qty}`).join('، ')}
          </div>
          <div class="order-meta" style="margin-top:4px;font-weight:500;color:var(--ink);">الإجمالي: ${esc(formatPrice(o.total))} · ${esc(o.date)}</div>
        </div>
        <select class="order-status-select" data-order-status="${idx}">
          ${['جديد', 'قيد التنفيذ', 'تم الشحن', 'مكتمل'].map(st => `<option ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
      </div>
    `).join('');
  }

  function populateAdminSettings() {
    const s = state.settings;
    document.getElementById('set-brand-ar').value = s.brandAr;
    document.getElementById('set-brand-en').value = s.brandEn;
    document.getElementById('set-announcement').value = s.announcement;
    document.getElementById('set-hero-title').value = s.heroTitle;
    document.getElementById('set-hero-subtitle').value = s.heroSubtitle;
    document.getElementById('set-currency').value = s.currency;
    document.getElementById('set-shipping').value = s.shippingFee;
    document.getElementById('set-free-ship').value = s.freeShippingThreshold;
    document.getElementById('set-coupon-code').value = s.couponCode;
    document.getElementById('set-coupon-pct').value = s.couponPercent;
    document.getElementById('set-whatsapp').value = s.whatsapp;
    document.getElementById('set-instagram').value = s.instagram;
    document.getElementById('set-location').value = s.location;
    document.getElementById('set-hero-preview').src = s.heroImage || 'images/hero.jpg';
    document.getElementById('set-story-preview').src = s.storyImage || 'images/atelier.jpg';

    document.getElementById('cred-name').value = state.adminCreds.name;
    document.getElementById('cred-email').value = state.adminCreds.email;
    document.getElementById('cred-password').value = state.adminCreds.password;
    document.getElementById('cred-auth-title').value = s.authTitle;
    document.getElementById('cred-auth-sub').value = s.authSubtitle;
    document.getElementById('cred-auth-quote').value = s.authQuote;
  }

  function openAdminManager(defaultTab = 'prices') {
    if (state.session.role !== 'admin') {
      openAuthModal('admin');
      return;
    }
    renderAdminProducts();
    renderAdminOrders();
    populateAdminSettings();
    switchAdminTab(defaultTab);
    openModal('admin-modal');
  }

  function switchAdminTab(tab) {
    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.adminTab === tab);
    });
    document.querySelectorAll('[data-admin-pane]').forEach(pane => {
      pane.hidden = pane.dataset.adminPane !== tab;
    });
  }

  /* ---------- Modals & Drawers Helpers ---------- */
  function openModal(id) {
    document.getElementById(id).hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
    const anyOpen = [...document.querySelectorAll('.modal-backdrop')].some(el => !el.hidden);
    if (!anyOpen) document.body.style.overflow = '';
  }

  function openDrawer(drawerId, backdropId) {
    document.getElementById(backdropId).hidden = false;
    const drawer = document.getElementById(drawerId);
    drawer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => drawer.classList.add('open'));
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer(drawerId, backdropId) {
    const drawer = document.getElementById(drawerId);
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      document.getElementById(backdropId).hidden = true;
      document.body.style.overflow = '';
    }, 240);
  }

  function switchAuthTab(tab) {
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.authTab === tab);
    });
    document.getElementById('login-customer-form').hidden = tab !== 'customer';
    document.getElementById('register-form').hidden = tab !== 'register';
    document.getElementById('login-admin-form').hidden = tab !== 'admin';
    document.getElementById('cust-login-error').hidden = true;
    document.getElementById('reg-error').hidden = true;
    document.getElementById('admin-login-error').hidden = true;
  }

  function openAuthModal(tab = 'customer') {
    const formsView = document.getElementById('auth-forms-view');
    const profileView = document.getElementById('customer-profile-view');
    if (state.session.role === 'customer' && tab !== 'admin') {
      const cust = state.customers.find(c => c.email === state.session.customerEmail);
      if (cust) {
        formsView.hidden = true;
        profileView.hidden = false;
        document.getElementById('profile-greeting-name').textContent = cust.name;
        document.getElementById('prof-name').value = cust.name;
        document.getElementById('prof-email').value = cust.email;
        document.getElementById('prof-new-pw').value = '';
        openModal('auth-modal');
        return;
      }
    }
    formsView.hidden = false;
    profileView.hidden = true;
    switchAuthTab(tab);
    openModal('auth-modal');
  }

  /* ---------- Refresh Everything ---------- */
  function refreshAll() {
    applyBranding();
    renderProducts();
    renderCart();
    renderWishlist();
  }

  /* ---------- Event Listeners ---------- */
  function initEvents() {
    // Sticky header subtle shadow
    window.addEventListener('scroll', () => {
      document.getElementById('site-header').classList.toggle('scrolled', window.scrollY > 12);
    }, { passive: true });

    // Mobile menu
    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      openDrawer('mobile-nav', 'mobile-nav-overlay');
    });
    document.getElementById('mobile-nav-close').addEventListener('click', () => {
      closeDrawer('mobile-nav', 'mobile-nav-overlay');
    });
    document.getElementById('mobile-nav-overlay').addEventListener('click', () => {
      closeDrawer('mobile-nav', 'mobile-nav-overlay');
    });
    document.querySelectorAll('.mobile-nav-links a').forEach(a => {
      a.addEventListener('click', () => closeDrawer('mobile-nav', 'mobile-nav-overlay'));
    });
    document.getElementById('mobile-login-btn').addEventListener('click', () => {
      closeDrawer('mobile-nav', 'mobile-nav-overlay');
      openAuthModal('customer');
    });
    document.getElementById('mobile-admin-btn').addEventListener('click', () => {
      closeDrawer('mobile-nav', 'mobile-nav-overlay');
      openAdminManager('prices');
    });

    // Search strip
    document.getElementById('search-toggle-btn').addEventListener('click', () => {
      const strip = document.getElementById('search-strip');
      strip.hidden = !strip.hidden;
      if (!strip.hidden) document.getElementById('search-input').focus();
    });
    document.getElementById('search-close-btn').addEventListener('click', () => {
      document.getElementById('search-strip').hidden = true;
      searchQuery = '';
      document.getElementById('search-input').value = '';
      renderProducts();
    });
    document.getElementById('search-input').addEventListener('input', e => {
      searchQuery = e.target.value;
      renderProducts();
    });

    // Category & Sort
    document.getElementById('filter-tabs').addEventListener('click', e => {
      const btn = e.target.closest('[data-category]');
      if (!btn) return;
      activeCategory = btn.dataset.category;
      document.querySelectorAll('.filter-tab').forEach(b => b.classList.toggle('active', b === btn));
      renderProducts();
    });
    document.getElementById('sort-select').addEventListener('change', e => {
      activeSort = e.target.value;
      renderProducts();
    });
    document.getElementById('reset-filters-btn').addEventListener('click', () => {
      activeCategory = 'all';
      searchQuery = '';
      document.getElementById('search-input').value = '';
      document.querySelectorAll('.filter-tab').forEach(b => b.classList.toggle('active', b.dataset.category === 'all'));
      renderProducts();
    });

    // Drawers & Header Buttons
    document.getElementById('cart-btn').addEventListener('click', () => {
      renderCart();
      openDrawer('cart-drawer', 'cart-backdrop');
    });
    document.getElementById('cart-close-btn').addEventListener('click', () => closeDrawer('cart-drawer', 'cart-backdrop'));
    document.getElementById('cart-backdrop').addEventListener('click', () => closeDrawer('cart-drawer', 'cart-backdrop'));

    document.getElementById('wishlist-btn').addEventListener('click', () => {
      renderWishlist();
      openDrawer('wishlist-drawer', 'wishlist-backdrop');
    });
    document.getElementById('wishlist-close-btn').addEventListener('click', () => closeDrawer('wishlist-drawer', 'wishlist-backdrop'));
    document.getElementById('wishlist-backdrop').addEventListener('click', () => closeDrawer('wishlist-drawer', 'wishlist-backdrop'));

    document.getElementById('account-btn').addEventListener('click', () => {
      if (state.session.role === 'admin') openAdminManager('prices');
      else openAuthModal('customer');
    });
    document.getElementById('footer-login-btn').addEventListener('click', () => openAuthModal('customer'));
    document.getElementById('footer-admin-btn').addEventListener('click', () => openAdminManager('prices'));
    document.getElementById('open-admin-inline-link').addEventListener('click', () => openAdminManager('prices'));

    // Admin Top Bar
    document.getElementById('toggle-inline-edit-btn').addEventListener('click', () => {
      state.session.inlineEdit = !state.session.inlineEdit;
      editingPriceId = null;
      saveState();
      refreshAll();
      if (state.session.inlineEdit) {
        document.getElementById('collection').scrollIntoView({ behavior: 'smooth' });
      }
    });
    document.getElementById('open-admin-panel-btn').addEventListener('click', () => openAdminManager('prices'));
    document.getElementById('open-manager-from-banner').addEventListener('click', () => openAdminManager('prices'));
    document.getElementById('admin-logout-btn').addEventListener('click', () => {
      state.session.role = null;
      state.session.inlineEdit = false;
      editingPriceId = null;
      saveState();
      refreshAll();
      showToast('تم تسجيل الخروج من إدارة المتجر');
    });

    // Global click delegation for products, wishlist, cart, modals
    document.addEventListener('click', e => {
      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      const wishBtn = e.target.closest('[data-toggle-wish]');
      if (wishBtn) {
        e.stopPropagation();
        const id = wishBtn.dataset.toggleWish;
        const idx = state.wishlist.indexOf(id);
        if (idx >= 0) {
          state.wishlist.splice(idx, 1);
          showToast('تمت الإزالة من المفضلة');
        } else {
          state.wishlist.push(id);
          showToast('أضفناها لمفضلتك');
        }
        saveState();
        refreshAll();
        return;
      }

      const quickAdd = e.target.closest('[data-quick-add]');
      if (quickAdd) {
        e.stopPropagation();
        addToCart(quickAdd.dataset.quickAdd);
        return;
      }

      const pickColor = e.target.closest('[data-pick-color]');
      if (pickColor) {
        e.stopPropagation();
        selectedColors[pickColor.dataset.pickColor] = Number(pickColor.dataset.colorIdx);
        renderProducts();
        return;
      }

      const startInline = e.target.closest('[data-start-price-edit]');
      if (startInline && state.session.role === 'admin' && state.session.inlineEdit) {
        e.stopPropagation();
        editingPriceId = startInline.dataset.startPriceEdit;
        renderProducts();
        return;
      }

      if (e.target.closest('[data-cancel-inline-price]')) {
        editingPriceId = null;
        renderProducts();
        return;
      }

      const openProd = e.target.closest('[data-open-product]');
      if (openProd) {
        openProductModal(openProd.dataset.openProduct);
        return;
      }

      const pdColor = e.target.closest('[data-pd-color]');
      if (pdColor) {
        const id = pdColor.dataset.pdId;
        const idx = Number(pdColor.dataset.pdColor);
        selectedColors[id] = idx;
        const p = state.products.find(x => x.id === id);
        document.getElementById('pd-color-name').textContent = p.colors[idx].name;
        document.querySelectorAll('[data-pd-color]').forEach((el, i) => el.classList.toggle('active', i === idx));
        renderProducts();
        return;
      }

      if (e.target.closest('#pd-add-btn')) {
        addToCart(e.target.closest('#pd-add-btn').dataset.id);
        closeModal('product-modal');
        openDrawer('cart-drawer', 'cart-backdrop');
        return;
      }

      if (e.target.closest('#pd-admin-edit-btn')) {
        closeModal('product-modal');
        openAdminManager('prices');
        return;
      }

      const qtyBtn = e.target.closest('[data-cart-qty]');
      if (qtyBtn) {
        const idx = Number(qtyBtn.dataset.cartQty);
        const delta = Number(qtyBtn.dataset.delta);
        if (state.cart[idx]) {
          state.cart[idx].qty += delta;
          if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
          saveState();
          refreshAll();
        }
        return;
      }

      const remBtn = e.target.closest('[data-cart-remove]');
      if (remBtn) {
        state.cart.splice(Number(remBtn.dataset.cartRemove), 1);
        saveState();
        refreshAll();
        return;
      }

      const delProd = e.target.closest('[data-delete-product]');
      if (delProd) {
        const id = delProd.dataset.deleteProduct;
        if (state.products.length <= 1) {
          showToast('لازم يكون فيه منتج واحد على الأقل في المتجر');
          return;
        }
        state.products = state.products.filter(p => p.id !== id);
        state.wishlist = state.wishlist.filter(x => x !== id);
        saveState();
        refreshAll();
        renderAdminProducts();
        showToast('تم حذف الحقيبة من المتجر');
        return;
      }

      // Close modal clicking backdrop
      if (e.target.classList.contains('modal-backdrop')) {
        closeModal(e.target.id);
      }
    });

    // Inline Price Save Form
    document.getElementById('product-grid').addEventListener('submit', e => {
      const form = e.target.closest('[data-save-inline-price]');
      if (!form) return;
      e.preventDefault();
      const id = form.dataset.saveInlinePrice;
      const val = Number(form.elements.newPrice.value);
      if (!val || val <= 0) return;
      const prod = state.products.find(p => p.id === id);
      if (prod) {
        prod.price = Math.round(val);
        editingPriceId = null;
        saveState();
        refreshAll();
        showToast(`تم تحديث سعر «${prod.name}» إلى ${formatPrice(prod.price)}`);
      }
    });

    // Coupon
    document.getElementById('apply-coupon-btn').addEventListener('click', () => {
      const code = document.getElementById('coupon-input').value.trim().toUpperCase();
      const expected = (state.settings.couponCode || '').trim().toUpperCase();
      if (code && expected && code === expected) {
        state.couponApplied = true;
        saveState();
        renderCart();
        showToast(`تم تطبيق خصم ${state.settings.couponPercent}%`);
      } else {
        showToast('كود الخصم غير صحيح');
      }
    });

    // Checkout
    document.getElementById('checkout-start-btn').addEventListener('click', () => {
      closeDrawer('cart-drawer', 'cart-backdrop');
      document.getElementById('checkout-form-view').hidden = false;
      document.getElementById('checkout-success-view').hidden = true;
      renderCart();
      openModal('checkout-modal');
    });

    document.getElementById('checkout-form').addEventListener('submit', e => {
      e.preventDefault();
      const { total } = calcCartTotals();
      const orderId = `GH-${Math.floor(2040 + Math.random() * 800)}`;
      const items = state.cart.map(item => {
        const p = state.products.find(x => x.id === item.productId);
        return { name: p.name, color: item.color, qty: item.qty, price: p.price };
      });
      state.orders.unshift({
        id: orderId,
        customerName: document.getElementById('co-name').value.trim(),
        phone: document.getElementById('co-phone').value.trim(),
        city: document.getElementById('co-city').value,
        address: document.getElementById('co-address').value.trim(),
        payment: document.getElementById('co-payment').value,
        items,
        total,
        status: 'جديد',
        date: new Date().toISOString().slice(0, 10),
      });
      state.cart = [];
      state.couponApplied = false;
      saveState();
      refreshAll();
      e.target.reset();
      document.getElementById('co-order-code').textContent = `#${orderId}`;
      document.getElementById('checkout-form-view').hidden = true;
      document.getElementById('checkout-success-view').hidden = false;
    });

    // Newsletter
    document.getElementById('newsletter-form').addEventListener('submit', e => {
      e.preventDefault();
      e.target.reset();
      showToast('نوّرتي قائمة غُرزة الشهرية');
    });

    // Auth Tabs & Password toggles
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
    });
    document.querySelectorAll('[data-toggle-pw]').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.togglePw);
        const isPw = input.type === 'password';
        input.type = isPw ? 'text' : 'password';
        btn.textContent = isPw ? 'إخفاء' : 'إظهار';
      });
    });
    document.getElementById('fill-demo-btn').addEventListener('click', () => {
      document.getElementById('admin-login-email').value = state.adminCreds.email;
      document.getElementById('admin-login-password').value = state.adminCreds.password;
    });
    document.getElementById('forgot-pw-btn').addEventListener('click', () => {
      showToast('في النسخة التجريبية تقدري تعملي حساب جديد أو تدخلي من تبويب إدارة المتجر');
    });

    // Customer Register
    document.getElementById('register-form').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('reg-name').value.trim();
      const email = document.getElementById('reg-email').value.trim().toLowerCase();
      const password = document.getElementById('reg-password').value;
      const err = document.getElementById('reg-error');
      if (state.customers.some(c => c.email === email)) {
        err.textContent = 'الإيميل ده مسجّل بالفعل، جرّبي تسجيل الدخول.';
        err.hidden = false;
        return;
      }
      state.customers.push({ name, email, password });
      state.session.role = 'customer';
      state.session.customerEmail = email;
      saveState();
      refreshAll();
      closeModal('auth-modal');
      showToast(`أهلاً بيكي يا ${name}`);
    });

    // Customer Login
    document.getElementById('login-customer-form').addEventListener('submit', e => {
      e.preventDefault();
      const email = document.getElementById('cust-email').value.trim().toLowerCase();
      const password = document.getElementById('cust-password').value.trim();
      const err = document.getElementById('cust-login-error');

      if (!email || !password) {
        err.textContent = 'اكتبي البريد الإلكتروني وكلمة السر أولاً.';
        err.hidden = false;
        return;
      }

      // Allow owner to accidentally sign in from customer tab too
      if (email === state.adminCreds.email.toLowerCase() && password === state.adminCreds.password) {
        state.session.role = 'admin';
        state.session.inlineEdit = true;
        saveState();
        refreshAll();
        closeModal('auth-modal');
        openAdminManager('prices');
        showToast('أهلاً بيكي، تم فتح لوحة إدارة المتجر');
        return;
      }

      const cust = state.customers.find(c => c.email === email && c.password === password);
      if (!cust) {
        err.textContent = 'الإيميل أو كلمة السر غير صحيحة، أو أنشئي حساباً جديداً أولاً.';
        err.hidden = false;
        return;
      }
      state.session.role = 'customer';
      state.session.customerEmail = cust.email;
      saveState();
      refreshAll();
      closeModal('auth-modal');
      showToast(`أهلاً بعودتك يا ${cust.name}`);
    });

    // Customer Profile Update & Logout
    document.getElementById('profile-edit-form').addEventListener('submit', e => {
      e.preventDefault();
      const cust = state.customers.find(c => c.email === state.session.customerEmail);
      if (!cust) return;
      cust.name = document.getElementById('prof-name').value.trim();
      cust.email = document.getElementById('prof-email').value.trim().toLowerCase();
      const npw = document.getElementById('prof-new-pw').value;
      if (npw.length >= 6) cust.password = npw;
      state.session.customerEmail = cust.email;
      saveState();
      refreshAll();
      closeModal('auth-modal');
      showToast('تم تحديث بيانات حسابك بنجاح');
    });
    document.getElementById('customer-logout-btn').addEventListener('click', () => {
      state.session.role = null;
      state.session.customerEmail = null;
      saveState();
      refreshAll();
      closeModal('auth-modal');
      showToast('تم تسجيل الخروج');
    });

    // Admin Login (reliable via both button click and Enter submit in sandboxed iframes)
    function handleAdminLogin() {
      const email = document.getElementById('admin-login-email').value.trim().toLowerCase();
      const pw = document.getElementById('admin-login-password').value.trim();
      const err = document.getElementById('admin-login-error');
      if (!email || !pw) {
        err.textContent = 'اكتبي بريد الإدارة وكلمة السر أو اضغطي «تعبئة تلقائية».';
        err.hidden = false;
        return;
      }
      if (email !== state.adminCreds.email.toLowerCase() || pw !== state.adminCreds.password) {
        err.textContent = 'بيانات دخول الإدارة غير مطابقة، تأكدي من الإيميل وكلمة السر.';
        err.hidden = false;
        return;
      }
      err.hidden = true;
      state.session.role = 'admin';
      state.session.inlineEdit = true;
      saveState();
      refreshAll();
      closeModal('auth-modal');
      openAdminManager('prices');
      showToast(`أهلاً يا ${state.adminCreds.name}، تقدري الآن تعدّلي الأسعار`);
    }
    document.getElementById('admin-login-submit-btn').addEventListener('click', handleAdminLogin);
    document.getElementById('login-admin-form').addEventListener('submit', e => {
      e.preventDefault();
      handleAdminLogin();
    });

    // Admin Tabs
    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchAdminTab(btn.dataset.adminTab));
    });

    // Admin Product Row Save
    document.getElementById('admin-products-list').addEventListener('submit', e => {
      const form = e.target.closest('[data-admin-prod-form]');
      if (!form) return;
      e.preventDefault();
      const id = form.dataset.adminProdForm;
      const prod = state.products.find(p => p.id === id);
      if (!prod) return;
      prod.name = form.elements.name.value.trim();
      prod.price = Math.max(1, Math.round(Number(form.elements.price.value) || prod.price));
      prod.oldPrice = Math.max(0, Math.round(Number(form.elements.oldPrice.value) || 0));
      prod.stock = Math.max(0, Math.round(Number(form.elements.stock.value) || 0));
      saveState();
      refreshAll();
      showToast(`تم حفظ تعديلات «${prod.name}»`);
    });

    // Change Image on Any Existing Product
    document.getElementById('admin-products-list').addEventListener('change', e => {
      const input = e.target.closest('[data-change-product-image]');
      if (!input || !input.files || !input.files[0]) return;
      const id = input.dataset.changeProductImage;
      const prod = state.products.find(p => p.id === id);
      if (!prod) return;
      compressImageFile(input.files[0], 640, 0.78, dataUrl => {
        const prev = prod.image;
        prod.image = dataUrl;
        if (saveState()) {
          renderAdminProducts();
          refreshAll();
          showToast(`تم تغيير صورة «${prod.name}»`);
        } else {
          prod.image = prev;
        }
      });
    });

    // Add New Product
    document.getElementById('add-product-toggle-btn').addEventListener('click', () => {
      const form = document.getElementById('new-product-form');
      form.hidden = !form.hidden;
    });
    document.getElementById('cancel-new-product-btn').addEventListener('click', () => {
      document.getElementById('new-product-form').hidden = true;
    });
    let uploadedImageData = '';
    const imageFileInput = document.getElementById('np-image-file');
    const npImageSelect = document.getElementById('np-image');
    const npPreview = document.getElementById('np-image-preview');
    npImageSelect.addEventListener('change', () => {
      if (!uploadedImageData) npPreview.src = npImageSelect.value;
    });
    imageFileInput.addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) {
        uploadedImageData = '';
        npPreview.src = npImageSelect.value;
        return;
      }
      compressImageFile(file, 640, 0.78, dataUrl => {
        uploadedImageData = dataUrl;
        npPreview.src = dataUrl;
        showToast('تم تجهيز صورة الحقيبة');
      });
    });

    document.getElementById('new-product-form').addEventListener('submit', e => {
      e.preventDefault();
      const cat = document.getElementById('np-cat').value;
      const newProd = {
        id: 'bag-' + Date.now(),
        name: document.getElementById('np-name').value.trim(),
        category: cat,
        categoryLabel: CATEGORY_LABELS[cat] || 'تشكيلة',
        price: Math.max(1, Math.round(Number(document.getElementById('np-price').value))),
        oldPrice: Math.max(0, Math.round(Number(document.getElementById('np-old-price').value) || 0)),
        stock: Math.max(0, Math.round(Number(document.getElementById('np-stock').value) || 0)),
        tag: 'جديد',
        tagTone: 'sage',
        material: 'خيط قطن مصري 100%',
        dimensions: 'حسب الموديل',
        hours: '15 ساعة شغل يدوي',
        lining: 'كتان طبيعي',
        desc: document.getElementById('np-desc').value.trim(),
        image: uploadedImageData || npImageSelect.value,
        featured: 99,
        createdAt: Date.now(),
        colors: [
          { name: 'كريمي', hex: '#EDE4D6' },
          { name: 'طمي', hex: '#B97E67' },
        ],
      };
      state.products.unshift(newProd);
      if (!saveState()) {
        state.products.shift();
        return;
      }
      uploadedImageData = '';
      e.target.reset();
      npPreview.src = npImageSelect.value;
      e.target.hidden = true;
      renderAdminProducts();
      refreshAll();
      showToast(`تمت إضافة «${newProd.name}» للمتجر`);
    });

    // Hero & Story Custom Image Uploads in Store Settings
    document.getElementById('set-hero-file').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      compressImageFile(file, 1100, 0.76, dataUrl => {
        const prev = state.settings.heroImage;
        state.settings.heroImage = dataUrl;
        if (saveState()) {
          document.getElementById('set-hero-preview').src = dataUrl;
          applyBranding();
          showToast('تم تحديث صورة الواجهة الرئيسية');
        } else {
          state.settings.heroImage = prev;
        }
      });
    });
    document.getElementById('reset-hero-img-btn').addEventListener('click', () => {
      delete state.settings.heroImage;
      saveState();
      document.getElementById('set-hero-preview').src = 'images/hero.jpg';
      applyBranding();
      showToast('تمت استعادة صورة البانر الأصلية');
    });
    document.getElementById('set-story-file').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      compressImageFile(file, 760, 0.76, dataUrl => {
        const prev = state.settings.storyImage;
        state.settings.storyImage = dataUrl;
        if (saveState()) {
          document.getElementById('set-story-preview').src = dataUrl;
          applyBranding();
          showToast('تم تحديث صورة «حكايتنا» وشاشة الدخول');
        } else {
          state.settings.storyImage = prev;
        }
      });
    });
    document.getElementById('reset-story-img-btn').addEventListener('click', () => {
      delete state.settings.storyImage;
      saveState();
      document.getElementById('set-story-preview').src = 'images/atelier.jpg';
      applyBranding();
      showToast('تمت استعادة صورة الورشة الأصلية');
    });

    // Order Status Update
    document.getElementById('admin-orders-list').addEventListener('change', e => {
      const sel = e.target.closest('[data-order-status]');
      if (!sel) return;
      state.orders[Number(sel.dataset.orderStatus)].status = sel.value;
      saveState();
      showToast('تم تحديث حالة الطلب');
    });

    // Store Settings Form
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
        couponCode: document.getElementById('set-coupon-code').value.trim().toUpperCase(),
        couponPercent: Math.min(90, Math.max(0, Number(document.getElementById('set-coupon-pct').value) || 0)),
        whatsapp: document.getElementById('set-whatsapp').value.trim(),
        instagram: document.getElementById('set-instagram').value.trim(),
        location: document.getElementById('set-location').value.trim(),
      });
      saveState();
      refreshAll();
      renderAdminProducts();
      showToast('تم حفظ إعدادات المتجر وتحديث الواجهة');
    });

    // Editable Admin Credentials & Login Copy Form
    document.getElementById('credentials-form').addEventListener('submit', e => {
      e.preventDefault();
      state.adminCreds.name = document.getElementById('cred-name').value.trim() || 'مريم';
      state.adminCreds.email = document.getElementById('cred-email').value.trim().toLowerCase();
      state.adminCreds.password = document.getElementById('cred-password').value;
      state.adminCreds.customized = true;

      state.settings.authTitle = document.getElementById('cred-auth-title').value.trim();
      state.settings.authSubtitle = document.getElementById('cred-auth-sub').value.trim();
      state.settings.authQuote = document.getElementById('cred-auth-quote').value.trim();
      saveState();
      refreshAll();
      showToast('تم تحديث بيانات الدخول وشاشة التسجيل');
    });

    // Reset All
    document.getElementById('reset-all-btn').addEventListener('click', () => {
      state = deepClone(DEFAULT_STATE);
      state.session.role = 'admin';
      saveState();
      refreshAll();
      renderAdminProducts();
      renderAdminOrders();
      populateAdminSettings();
      showToast('تمت استعادة البيانات الافتراضية');
    });
  }

  initEvents();
  refreshAll();
})();
