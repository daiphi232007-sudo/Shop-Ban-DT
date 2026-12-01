// ============================================================
//  public/js/app.js
//  Logic Frontend – Kết nối với Backend API tại localhost:3000
// ============================================================

const API = '/api';

// ============================================================
//  STATE – Trạng thái toàn cục của ứng dụng
// ============================================================
const state = {
    user:     JSON.parse(localStorage.getItem('phi_user'))  || null,
    token:    localStorage.getItem('phi_token')              || null,
    cart:     JSON.parse(localStorage.getItem('phi_cart'))   || [],  // [{ product, qty }]
    products: [],
    filter:   'Tất cả',
    sort:     'default',
    priceMin: 0,   // 0 = không giới hạn
    priceMax: 0,   // 0 = không giới hạn
    appliedVoucher: null, // { code, title, discount, final_amount }
};

// ============================================================
//  INSTALLMENT STATE – Quản lý trạng thái tính trả góp
// ============================================================
const instState = {
    method: 'finance',       // 'finance' (công ty tài chính)
    packageType: 'zero',     // 'zero' (0% lãi suất) | 'standard' (lãi suất chuẩn 1.49%/tháng)
    term: 6,                 // 3, 6, 9, 12 tháng
    downpayPct: 20,          // 0, 20, 30, 50 %
    productId: null
};

// ============================================================
//  HELPERS
// ============================================================
const fmt = (n) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n);

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function getBrandFallback(brand) {
    const b = (brand || '').toLowerCase();
    switch (b) {
        case 'apple': return '/images/products/apple/5.png';
        case 'samsung': return '/images/products/samsung/21.jpg';
        case 'xiaomi': return '/images/products/xiaomi/41.jpg';
        case 'oppo': return '/images/products/oppo/66.jpg';
        case 'vivo': return '/images/products/vivo/81.jpg';
        default: return '/images/products/apple/5.png';
    }
}
window.getBrandFallback = getBrandFallback;

// Chuẩn hóa URL hình ảnh sản phẩm (Hỗ trợ URL online http/https, Data URL base64, domain web, local path và shortname theo hãng)
function normalizeProductImageUrl(url, brand = '') {
    if (!url) return '';
    let trimmed = String(url).trim().replace(/^["']|["']$/g, '');
    if (!trimmed) return '';

    // 1. Link online trực tiếp (http://, https://), data:image/ hoặc blob: -> giữ nguyên 100%
    if (/^(https?:\/\/|data:image\/|blob:)/i.test(trimmed)) {
        return trimmed;
    }

    // 1b. Link bắt đầu bằng // -> thêm https:
    if (trimmed.startsWith('//')) {
        return 'https:' + trimmed;
    }

    // 1c. Link online nhưng người dùng dán thiếu http/https (VD: cdn.tgdd.vn/... hoặc images.samsung.com/...)
    if (/^(www\.|[a-zA-Z0-9-]+\.[a-zA-Z]{2,}\/)/i.test(trimmed) && !trimmed.startsWith('images/')) {
        return 'https://' + trimmed;
    }

    // 2. Bắt đầu bằng /images/ -> chuẩn hóa bỏ dấu xuyệt thừa
    if (trimmed.startsWith('/images/')) {
        return trimmed.replace(/\/+/g, '/');
    }

    // 3. Thiếu dấu / ở đầu nhưng có images/ -> thêm /
    if (trimmed.startsWith('images/')) {
        return '/' + trimmed.replace(/\/+/g, '/');
    }

    // 4. Nếu gõ products/... hoặc /products/...
    if (/^\/?products\//i.test(trimmed)) {
        return '/images/' + trimmed.replace(/^\/+/, '');
    }

    const clean = trimmed.replace(/^\/+/, '');

    // 5. Nếu gõ tên thư mục hãng + file (vd: "samsung/21.jpg", "oppo/66.jpg")
    if (/^(apple|samsung|xiaomi|oppo|vivo)\//i.test(clean)) {
        return '/images/products/' + clean;
    }

    // 6. Nếu gõ tên file ngắn gọn (vd: "s24.png", "21.jpg"):
    // Kiểm tra catalog ảnh mẫu trước
    if (window.SAMPLE_PHONE_IMAGES) {
        const brandKey = Object.keys(window.SAMPLE_PHONE_IMAGES).find(k => k.toLowerCase() === (brand || '').toLowerCase());
        if (brandKey && window.SAMPLE_PHONE_IMAGES[brandKey]) {
            const found = window.SAMPLE_PHONE_IMAGES[brandKey].find(item => item.file.toLowerCase() === clean.toLowerCase());
            if (found) return found.url;
        }
    }

    // Nếu có hãng cụ thể và file không chứa dấu gạch chéo -> trỏ vào đúng thư mục hãng đó
    const bLower = (brand || '').toLowerCase();
    if (['apple', 'samsung', 'xiaomi', 'oppo', 'vivo'].includes(bLower) && !clean.includes('/')) {
        return `/images/products/${bLower}/${clean}`;
    }

    // Mặc định tự động nối /images/ vào đầu
    return '/images/' + clean;
}
window.normalizeProductImageUrl = normalizeProductImageUrl;


function showToast(msg, type = '') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove('show'), 3000);
}

// Lưu giỏ hàng vào localStorage
function saveCart() {
    localStorage.setItem('phi_cart', JSON.stringify(state.cart));
}

// ============================================================
//  PHONE VARIANT HELPERS (MÀU SẮC & DUNG LƯỢNG)
// ============================================================
let currentDetailProduct = null;
let currentDetailVariant = {
    color: '',
    storage: '',
    productId: null
};
let quickSelectVariant = {
    product: null,
    color: '',
    storage: ''
};

function parseStorageSize(str) {
    if (!str) return 0;
    const match = String(str).match(/(\d+)\s*(GB|TB)/i);
    if (!match) return 0;
    const val = parseInt(match[1], 10);
    return match[2].toUpperCase() === 'TB' ? val * 1024 : val;
}

function getProductColorOptions(product) {
    if (!product) return [];
    if (product.colors) {
        if (Array.isArray(product.colors) && product.colors.length) return product.colors;
        try {
            const parsed = typeof product.colors === 'string' ? JSON.parse(product.colors) : product.colors;
            if (Array.isArray(parsed) && parsed.length) return parsed;
        } catch(e){}
    }
    const name = (product.name || '').toLowerCase();
    const brand = (product.brand || '').toLowerCase();

    if (brand.includes('apple')) {
        if (name.includes('pro')) {
            return [
                { name: 'Titan Sa Mạc', hex: '#c5ad98' },
                { name: 'Titan Tự Nhiên', hex: '#9e9a93' },
                { name: 'Titan Trắng', hex: '#f2f2f2' },
                { name: 'Titan Đen', hex: '#3b3a38' }
            ];
        } else {
            return [
                { name: 'Xanh Lưu Ly', hex: '#406385' },
                { name: 'Xanh Mòng Két', hex: '#779997' },
                { name: 'Hồng Phấn', hex: '#e3b7c2' },
                { name: 'Trắng Ánh Sao', hex: '#f5f5f0' },
                { name: 'Đen Midnight', hex: '#1e2022' }
            ];
        }
    } else if (brand.includes('samsung')) {
        if (name.includes('ultra')) {
            return [
                { name: 'Xám Titan', hex: '#787a7d' },
                { name: 'Đen Titan', hex: '#2a2a2b' },
                { name: 'Tím Titan', hex: '#585368' },
                { name: 'Vàng Titan', hex: '#ded4c3' }
            ];
        }
        return [
            { name: 'Đen Onyx', hex: '#262626' },
            { name: 'Xám Marble', hex: '#878a8f' },
            { name: 'Tím Cobalt', hex: '#524e6b' },
            { name: 'Vàng Amber', hex: '#e2d8bd' }
        ];
    } else if (brand.includes('xiaomi')) {
        return [
            { name: 'Đen Tuyết Sơn', hex: '#222222' },
            { name: 'Xanh Ngọc Bích', hex: '#2a6358' },
            { name: 'Trắng Pha Lê', hex: '#f3f5f8' },
            { name: 'Xám Titan', hex: '#7a8087' }
        ];
    } else if (brand.includes('oppo')) {
        return [
            { name: 'Nâu Hổ Phách', hex: '#a6724a' },
            { name: 'Bạc Ánh Trăng', hex: '#d6dade' },
            { name: 'Đen Thạch Anh', hex: '#1e2023' }
        ];
    } else {
        return [
            { name: 'Đen Huyền Bí', hex: '#1c1d1f' },
            { name: 'Trắng Tinh Khôi', hex: '#f5f6f8' },
            { name: 'Xanh Biển Sâu', hex: '#204060' }
        ];
    }
}

function getProductStorageOptions(product) {
    if (!product) return ['256GB'];
    if (product.storages) {
        if (Array.isArray(product.storages) && product.storages.length) return product.storages;
        try {
            const parsed = typeof product.storages === 'string' ? JSON.parse(product.storages) : product.storages;
            if (Array.isArray(parsed) && parsed.length) return parsed;
        } catch(e){}
    }

    const baseName = (product.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
    const related = state.products.filter(p => {
        const pBase = (p.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
        return pBase.toLowerCase() === baseName.toLowerCase() && p.brand.toLowerCase() === product.brand.toLowerCase();
    });

    const storagesSet = new Set();
    related.forEach(p => {
        const match = p.name.match(/\b(64GB|128GB|256GB|512GB|1TB|2TB)\b/i);
        if (match) storagesSet.add(match[1].toUpperCase());
    });

    if (storagesSet.size > 1) {
        return Array.from(storagesSet).sort((a,b) => parseStorageSize(a) - parseStorageSize(b));
    }

    const match = product.name.match(/\b(64GB|128GB|256GB|512GB|1TB)\b/i);
    const curr = match ? match[1].toUpperCase() : '256GB';
    if (curr === '128GB') return ['128GB', '256GB', '512GB'];
    if (curr === '256GB') return ['128GB', '256GB', '512GB', '1TB'];
    if (curr === '512GB') return ['256GB', '512GB', '1TB'];
    if (curr === '1TB') return ['256GB', '512GB', '1TB'];
    return ['128GB', '256GB', '512GB'];
}

function getVariantForStorage(product, storage) {
    if (!product) return product;
    const baseName = (product.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
    const sibling = state.products.find(p => {
        const pBase = (p.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
        return pBase.toLowerCase() === baseName.toLowerCase() && 
               p.brand.toLowerCase() === product.brand.toLowerCase() &&
               p.name.toLowerCase().includes(storage.toLowerCase());
    });
    if (sibling) return sibling;

    const currMatch = product.name.match(/\b(64GB|128GB|256GB|512GB|1TB)\b/i);
    const currStorage = currMatch ? currMatch[1].toUpperCase() : '256GB';
    const currSize = parseStorageSize(currStorage);
    const targetSize = parseStorageSize(storage);
    const diffGb = targetSize - currSize;
    let adjustedPrice = Number(product.price) + (diffGb * 20000);
    if (adjustedPrice < 10000000) adjustedPrice = Number(product.price);
    return {
        ...product,
        name: `${baseName} ${storage}`,
        price: adjustedPrice
    };
}

function selectProductColor(colorName) {
    currentDetailVariant.color = colorName;
    const label = $('#selected-color-label');
    if (label) label.textContent = colorName;

    $('.detail-variants .color-pill').forEach(btn => {
        const name = btn.querySelector('.color-pill-name')?.textContent;
        btn.classList.toggle('active', name === colorName);
    });
}

function selectProductStorage(storageName) {
    currentDetailVariant.storage = storageName;
    const p = currentDetailProduct;
    if (!p) return;

    const baseName = (p.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
    const siblingProduct = state.products.find(x => {
        const xBase = (x.name || '').replace(/\s*\b(64|128|256|512)GB\b|\s*\b(1|2)TB\b/gi, '').trim();
        return xBase.toLowerCase() === baseName.toLowerCase() &&
               x.brand.toLowerCase() === p.brand.toLowerCase() &&
               x.name.toLowerCase().includes(storageName.toLowerCase());
    });

    if (siblingProduct && siblingProduct.id !== p.id) {
        const savedColor = currentDetailVariant.color;
        openProductDetail(siblingProduct.id);
        selectProductColor(savedColor);
        return;
    }

    const targetVariant = getVariantForStorage(p, storageName);
    currentDetailProduct = targetVariant;

    const nameEl = $('.detail-name');
    if (nameEl) nameEl.textContent = targetVariant.name;
    const priceEl = $('.detail-price');
    if (priceEl) priceEl.textContent = fmt(targetVariant.price);
    const label = $('#selected-storage-label');
    if (label) label.textContent = storageName;

    $('.detail-variants .storage-pill').forEach(btn => {
        const size = btn.querySelector('.storage-size')?.textContent;
        btn.classList.toggle('active', size === storageName);
    });

    updateInstallmentCalculation();
}

function openQuickVariantModal(productId) {
    const p = state.products.find(x => x.id === productId);
    if (!p) return;

    if (!state.user) {
        showToast('Vui lòng đăng nhập để thêm vào giỏ hàng.', 'error');
        openModal('login');
        return;
    }

    if (p.is_locked) {
        showToast('Chiếc máy cuối cùng đang được giữ trong giỏ hàng của khách khác. Vui lòng quay lại sau ít phút!', 'error');
        return;
    }

    const colors = getProductColorOptions(p);
    const storages = getProductStorageOptions(p);
    const currCapMatch = p.name.match(/\b(64GB|128GB|256GB|512GB|1TB|2TB)\b/i);
    const defaultStorage = currCapMatch ? currCapMatch[1].toUpperCase() : (storages[0] || '256GB');
    const defaultColor = colors[0]?.name || 'Tiêu chuẩn';

    quickSelectVariant = {
        product: p,
        color: defaultColor,
        storage: defaultStorage
    };

    const modal = $('#modal');
    const overlay = $('#modal-overlay');

    modal.innerHTML = `
        <div class="quick-variant-modal">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
                <h3 style="font-size:18px;font-weight:800;color:var(--black);margin:0">
                    Tùy chọn phiên bản điện thoại
                </h3>
                <button onclick="closeModal()" style="font-size:22px;color:var(--gray-400);line-height:1">✕</button>
            </div>

            <div class="quick-modal-header">
                <img src="${p.image_url || getBrandFallback(p.brand)}" alt="${p.name}" class="quick-modal-img" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
                <div>
                    <div style="font-size:11px;font-weight:700;color:var(--gray-400);text-transform:uppercase">${p.brand}</div>
                    <div class="quick-modal-title" id="quick-modal-name">${p.name}</div>
                    <div class="quick-modal-price" id="quick-modal-price">${fmt(p.price)}</div>
                </div>
            </div>

            <!-- Dung lượng -->
            <div class="variant-picker-group" style="margin-bottom:14px">
                <div class="variant-header">
                    <span>Dung lượng bộ nhớ:</span>
                    <strong id="quick-storage-label">${quickSelectVariant.storage}</strong>
                </div>
                <div class="variant-storage-list">
                    ${storages.map(st => {
                        const variantP = getVariantForStorage(p, st);
                        const isActive = (st === quickSelectVariant.storage);
                        return `
                            <button type="button" 
                                class="storage-pill ${isActive ? 'active' : ''}" 
                                onclick="quickSelectStorage('${st}')">
                                <span class="storage-size">${st}</span>
                                <span class="storage-price-hint">${fmt(variantP.price)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>

            <!-- Màu sắc -->
            <div class="variant-picker-group">
                <div class="variant-header">
                    <span>Màu sắc:</span>
                    <strong id="quick-color-label">${quickSelectVariant.color}</strong>
                </div>
                <div class="variant-color-list">
                    ${colors.map(c => {
                        const isActive = (c.name === quickSelectVariant.color);
                        return `
                            <button type="button" 
                                class="color-pill ${isActive ? 'active' : ''}" 
                                onclick="quickSelectColor('${c.name}')">
                                <span class="color-dot-indicator" style="background:${c.hex}"></span>
                                <span class="color-pill-name">${c.name}</span>
                                <span class="color-check-icon">✓</span>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>

            <div class="quick-modal-actions">
                <button class="btn-hero-primary" style="flex:1" onclick="submitQuickAddToCart()">
                    + Thêm vào giỏ hàng ngay
                </button>
                <button class="btn-detail-outline" onclick="closeModal(); openProductDetail(${p.id})">
                    Xem chi tiết
                </button>
            </div>
        </div>
    `;

    overlay.classList.add('open');
}

function quickSelectColor(colorName) {
    quickSelectVariant.color = colorName;
    const label = $('#quick-color-label');
    if (label) label.textContent = colorName;
    $('.quick-variant-modal .color-pill').forEach(btn => {
        const name = btn.querySelector('.color-pill-name')?.textContent;
        btn.classList.toggle('active', name === colorName);
    });
}

function quickSelectStorage(storageName) {
    quickSelectVariant.storage = storageName;
    const p = quickSelectVariant.product;
    const targetVariant = getVariantForStorage(p, storageName);
    quickSelectVariant.product = targetVariant;

    const label = $('#quick-storage-label');
    if (label) label.textContent = storageName;
    const nameEl = $('#quick-modal-name');
    if (nameEl) nameEl.textContent = targetVariant.name;
    const priceEl = $('#quick-modal-price');
    if (priceEl) priceEl.textContent = fmt(targetVariant.price);

    $('.quick-variant-modal .storage-pill').forEach(btn => {
        const size = btn.querySelector('.storage-size')?.textContent;
        btn.classList.toggle('active', size === storageName);
    });
}

function submitQuickAddToCart() {
    if (!quickSelectVariant.product) return;
    addToCart(quickSelectVariant.product, quickSelectVariant.color, quickSelectVariant.storage);
    closeModal();
}


// ============================================================
//  AUTH – Quản lý đăng nhập / đăng xuất
// ============================================================
function updateNavAuth() {
    const guestEl = $('#nav-guest');
    const userEl  = $('#nav-user');
    const nameEl  = $('#nav-username');
    const avatarEl = $('#nav-avatar-char');
    const adminNavBtn = $('#nav-admin-btn');
    const dropdownAdminLink = $('#dropdown-admin-link');
    const notifBtn = $('#btn-notif-nav');

    if (state.user) {
        guestEl.style.display = 'none';
        userEl.style.display  = 'flex';
        nameEl.textContent    = state.user.full_name.split(' ').slice(-1)[0]; // Lấy tên
        avatarEl.textContent  = state.user.full_name.charAt(0).toUpperCase();

        const isStaff = ['admin', 'warehouse', 'sales'].includes(state.user.role);
        if (adminNavBtn) adminNavBtn.style.display = isStaff ? 'inline-flex' : 'none';
        if (dropdownAdminLink) dropdownAdminLink.style.display = isStaff ? 'flex' : 'none';

        if (notifBtn) notifBtn.style.display = 'inline-flex';
        refreshNotificationsBadge();
    } else {
        guestEl.style.display = 'flex';
        userEl.style.display  = 'none';
        if (adminNavBtn) adminNavBtn.style.display = 'none';
        if (dropdownAdminLink) dropdownAdminLink.style.display = 'none';
        if (notifBtn) notifBtn.style.display = 'none';
    }
}

function logout() {
    state.user  = null;
    state.token = null;
    localStorage.removeItem('phi_user');
    localStorage.removeItem('phi_token');
    updateNavAuth();
    closeUserMenu();
    showToast('Đã đăng xuất thành công.', 'success');
    navigateTo('home');
}

// ============================================================
//  CART – Quản lý giỏ hàng
// ============================================================
function updateCartBadge() {
    const total = state.cart.reduce((s, i) => s + i.qty, 0);
    const badge = $('#cart-badge');
    badge.textContent = total;
    total > 0 ? badge.classList.add('show') : badge.classList.remove('show');
}

async function addToCart(product, color = null, storage = null) {
    // Phải đăng nhập mới được đặt hàng
    if (!state.user) {
        showToast('Vui lòng đăng nhập để thêm vào giỏ hàng.', 'error');
        openModal('login');
        return;
    }
    if (product.stock_quantity === 0) {
        showToast('Sản phẩm này đã hết hàng!', 'error');
        return;
    }
    if (product.is_locked) {
        showToast('Chiếc máy cuối cùng đang được giữ trong giỏ hàng của khách khác. Vui lòng quay lại sau ít phút!', 'error');
        return;
    }

    if (!color) {
        const colors = getProductColorOptions(product);
        color = colors.length ? colors[0].name : 'Tiêu chuẩn';
    }
    if (!storage) {
        const storages = getProductStorageOptions(product);
        const nameMatch = product.name.match(/\b(64GB|128GB|256GB|512GB|1TB|2TB)\b/i);
        storage = nameMatch ? nameMatch[1].toUpperCase() : (storages.length ? storages[0] : '256GB');
    }

    const existing = state.cart.find(i => 
        i.product.id === product.id && 
        (i.color || '') === (color || '') && 
        (i.storage || '') === (storage || '')
    );

    if (existing) {
        if (existing.qty >= product.stock_quantity) {
            showToast('Đã đạt giới hạn số lượng trong kho!', 'error');
            return;
        }
        existing.qty += 1;
    } else {
        // NẾU CHỈ CÒN 1 SẢN PHẨM: KÍCH HOẠT KHÓA TẠM THỜI (CART RESERVATION LOCK)
        if (product.stock_quantity === 1) {
            try {
                const res = await fetch(`${API}/products/${product.id}/lock-cart`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${state.token}`
                    }
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    showToast(data.message || 'Sản phẩm cuối cùng đang được giữ bởi khách hàng khác!', 'error');
                    reloadAllProductsData();
                    return;
                }
                product.is_locked_by_me = true;
                product.lock_expires_at = data.lock_expires_at;
            } catch (err) {
                console.error('Lỗi khi gọi lock-cart API:', err);
            }
        }

        state.cart.push({
            product,
            qty: 1,
            color,
            storage,
            is_locked_by_me: product.stock_quantity === 1,
            lock_expires_at: product.lock_expires_at || null
        });
    }

    saveCart();
    updateCartBadge();

    if (product.stock_quantity === 1) {
        showToast(`🔒 Đã tạm khóa giữ chiếc máy cuối cùng "${product.name}" trong 10 phút! Vui lòng hoàn tất thanh toán.`, 'success');
        reloadAllProductsData();
    } else {
        showToast(`Đã thêm "${product.name}" (${color} • ${storage}) vào giỏ hàng!`, 'success');
    }
}

// ============================================================
//  API CALLS
// ============================================================
async function fetchProducts() {
    const headers = {};
    if (state.token) {
        headers['Authorization'] = `Bearer ${state.token}`;
    }
    const res  = await fetch(`${API}/products`, { headers });
    const data = await res.json();
    return data.success ? data.data : [];
}

async function reloadAllProductsData() {
    state.products = await fetchProducts();
    if ($('#page-home')?.classList.contains('active')) {
        renderHomeFeatured();
    }
    if ($('#page-products')?.classList.contains('active')) {
        applyFilter(state.filter);
    }
}

async function doRegister(email, password, full_name) {
    const res  = await fetch(`${API}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, full_name }),
    });
    return res.json();
}

async function doLogin(email, password) {
    const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
    });
    return res.json();
}

async function doCheckout(shipping_address) {
    const items = state.cart.map(i => ({ product_id: i.product.id, quantity: i.qty }));
    const res   = await fetch(`${API}/orders`, {
        method: 'POST',
        headers: {
            'Content-Type':  'application/json',
            'Authorization': `Bearer ${state.token}`,
        },
        body: JSON.stringify({ shipping_address, items }),
    });
    return res.json();
}

async function fetchMyOrders() {
    const res  = await fetch(`${API}/orders/my-orders`, {
        headers: { 'Authorization': `Bearer ${state.token}` },
    });
    return res.json();
}

// ============================================================
//  RENDER – Các hàm vẽ giao diện
// ============================================================

// Helper render box empty SVG
function emptyBoxSvg() {
    return `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>`;
}

// Helper render trạng thái tồn kho & Khóa giỏ hàng (khi còn 1 máy)
function getProductStockHtml(p) {
    if (p.is_locked) {
        return `<div class="product-stock-locked">🔒 Đang có khách giữ (Tạm khóa)</div>`;
    }
    if (p.is_locked_by_me) {
        return `<div class="product-stock-ok">⏱️ Bạn đang giữ máy cuối trong giỏ</div>`;
    }
    if (p.stock_quantity === 1) {
        return `<div class="product-stock-urgent">⚡ Chỉ còn 1 máy duy nhất!</div>`;
    }
    return `<div class="${p.stock_quantity > 0 ? 'product-stock-ok' : 'product-stock-out'}">
        ${p.stock_quantity > 0 ? `Còn ${p.stock_quantity} máy` : 'Tạm hết hàng'}
    </div>`;
}

// Helper render nút thêm vào giỏ hàng
function getProductAddBtnHtml(p) {
    const isOut = p.stock_quantity === 0;
    const isLocked = p.is_locked;
    const isLockedByMe = p.is_locked_by_me;

    let btnText = '+ Thêm vào giỏ';
    let disabledAttr = '';
    let extraClass = '';

    if (isOut) {
        btnText = 'Hết hàng';
        disabledAttr = 'disabled';
    } else if (isLocked) {
        btnText = '🔒 Tạm khóa giữ chỗ';
        disabledAttr = 'disabled';
        extraClass = 'btn-cart-locked';
    } else if (isLockedByMe) {
        btnText = '✓ Đang giữ trong giỏ';
        extraClass = 'btn-cart-mine';
    }

    return `
        <button class="btn-add-cart ${extraClass}"
            onclick="event.stopPropagation(); ${isLockedByMe ? "navigateTo('cart')" : `openQuickVariantModal(${p.id})`}"
            ${disabledAttr}
            title="${isLocked ? 'Chiếc máy cuối cùng đang được giữ trong giỏ hàng của khách khác' : ''}">
            ${btnText}
        </button>
    `;
}

// Vẽ danh sách sản phẩm ra lưới
function renderProducts(products) {
    const grid = $('#product-grid');
    if (!grid) return;

    if (products.length === 0) {
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
            <div class="empty-icon">${emptyBoxSvg()}</div>
            <p>Không tìm thấy sản phẩm phù hợp.</p>
        </div>`;
        return;
    }

    grid.innerHTML = products.map(p => `
        <div class="product-card" onclick="openProductDetail(${p.id})">
            <div class="product-img-wrap">
                <img src="${p.image_url || getBrandFallback(p.brand)}"
                     alt="${p.name}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
            </div>
            <div class="product-info">
                <div class="product-brand">${p.brand}</div>
                <div class="product-name">${p.name}</div>
                <div class="product-price">${fmt(p.price)}</div>
                ${getProductStockHtml(p)}
            </div>
            ${getProductAddBtnHtml(p)}
        </div>
    `).join('');
}

// ============================================================
//  NAVIGATION – SPA Routing
// ============================================================
function navigateTo(page, subtab = null) {
    const footer = $('.footer-pro');

    if (page === 'admin') {
        if (!state.user) {
            showToast('Vui lòng đăng nhập với tài khoản Quản trị viên.', 'error');
            openModal('login');
            return;
        }
        if (!['admin', 'warehouse', 'sales'].includes(state.user.role)) {
            showToast('Tài khoản của bạn không có quyền truy cập khu vực Quản trị!', 'error');
            return;
        }
        if (footer) footer.style.display = 'none';
        initAdminDashboard();
    } else {
        if (footer) footer.style.display = 'block';
    }

    if (page === 'profile') {
        if (!state.user) {
            showToast('Vui lòng đăng nhập để xem trang cá nhân và hộp thư.', 'error');
            openModal('login');
            return;
        }
        loadUserProfile();
        if (subtab) switchProfileTab(subtab);
    }

    if (page === 'checkout') {
        if (!state.user) {
            showToast('Vui lòng đăng nhập để tiến hành thanh toán.', 'error');
            openModal('login');
            return;
        }
        if (state.cart.length === 0) {
            showToast('Giỏ hàng trống! Vui lòng chọn sản phẩm.', 'error');
            navigateTo('products');
            return;
        }
        renderCheckout();
    }

    if (page !== 'sepay-payment' && typeof stopSepayPolling === 'function') {
        stopSepayPolling();
    }

    $$('.page').forEach(p => p.classList.remove('active'));
    $$('.nav-link').forEach(l => l.classList.remove('active'));

    const pageEl = $(`#page-${page}`);
    const linkEl = $(`.nav-link[data-page="${page}"]`);
    if (pageEl) pageEl.classList.add('active');
    if (linkEl) linkEl.classList.add('active');

    // Tải dữ liệu theo trang
    if (page === 'products') renderProductsPage();
    if (page === 'cart')     renderCart();
    if (page === 'orders')   renderOrders();

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function navigateToBrand(brand) {
    state.filter = brand;
    navigateTo('products');
    applyFilter(brand);
}

async function renderProductsPage() {
    const grid = $('#product-grid');
    if (!grid) return;
    grid.innerHTML = '<div class="spinner"></div>';
    state.products = await fetchProducts();
    applyFilter(state.filter);
}

// Helper: vẽ danh sách sản phẩm ra một grid container bất kỳ
function renderGrid(products, containerId) {
    const grid = $(`#${containerId}`);
    if (!grid) return;

    if (products.length === 0) {
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
            <div class="empty-icon">${emptyBoxSvg()}</div>
            <p>Không có sản phẩm nào.</p>
        </div>`;
        return;
    }

    grid.innerHTML = products.map(p => `
        <div class="product-card" onclick="openProductDetail(${p.id})">
            <div class="product-img-wrap">
                <img src="${p.image_url || getBrandFallback(p.brand)}"
                     alt="${p.name}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
            </div>
            <div class="product-info">
                <div class="product-brand">${p.brand}</div>
                <div class="product-name">${p.name}</div>
                <div class="product-price">${fmt(p.price)}</div>
                ${getProductStockHtml(p)}
            </div>
            ${getProductAddBtnHtml(p)}
        </div>
    `).join('');
}

// ============================================================
//  HERO BANNER SLIDER (CAROUSEL)
// ============================================================
let currentSlide = 0;
let sliderTimer = null;

function showSlide(index) {
    const slides = $$('.hero-slide');
    const dots   = $$('.slider-dot');
    if (slides.length === 0) return;

    if (index >= slides.length) currentSlide = 0;
    else if (index < 0) currentSlide = slides.length - 1;
    else currentSlide = index;

    slides.forEach((s, i) => s.classList.toggle('active', i === currentSlide));
    dots.forEach((d, i) => d.classList.toggle('active', i === currentSlide));
}

function nextSlide() {
    showSlide(currentSlide + 1);
    resetSliderTimer();
}

function prevSlide() {
    showSlide(currentSlide - 1);
    resetSliderTimer();
}

function goToSlide(index) {
    showSlide(index);
    resetSliderTimer();
}

function startSliderAutoPlay() {
    stopSliderAutoPlay();
    sliderTimer = setInterval(() => {
        showSlide(currentSlide + 1);
    }, 4000); // Tự động chuyển ảnh sau 4 giây
}

function stopSliderAutoPlay() {
    if (sliderTimer) clearInterval(sliderTimer);
}

function resetSliderTimer() {
    stopSliderAutoPlay();
    startSliderAutoPlay();
}

function initHeroSlider() {
    const sliderWrap = $('#hero-slider');
    if (!sliderWrap) return;

    showSlide(0);
    startSliderAutoPlay();

    // Tạm dừng khi hover chuột vào banner
    sliderWrap.addEventListener('mouseenter', stopSliderAutoPlay);
    sliderWrap.addEventListener('mouseleave', startSliderAutoPlay);
}

// ============================================================
//  FLASH SALE COUNTDOWN TIMER
// ============================================================
let countdownInterval = null;

function initCountdown() {
    if (countdownInterval) clearInterval(countdownInterval);

    function updateTimer() {
        const now = new Date();
        const end = new Date();
        end.setHours(23, 59, 59, 999);
        const diff = end - now;

        if (diff <= 0) {
            end.setDate(end.getDate() + 1);
        }

        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const mins  = Math.floor((diff / (1000 * 60)) % 60);
        const secs  = Math.floor((diff / 1000) % 60);

        const pad = (n) => String(n).padStart(2, '0');
        const hEl = $('#cd-hours');
        const mEl = $('#cd-mins');
        const sEl = $('#cd-secs');

        if (hEl) hEl.textContent = pad(hours);
        if (mEl) mEl.textContent = pad(mins);
        if (sEl) sEl.textContent = pad(secs);
    }

    updateTimer();
    countdownInterval = setInterval(updateTimer, 1000);
}

// ============================================================
//  HIỂN THỊ CÁC KHỐI SẢN PHẨM TRÊN TRANG CHỦ
// ============================================================

// 1. Đang giảm giá sốc (Flash Sale)
function renderHomeFlashSale(products) {
    const grid = $('#home-flash-grid');
    if (!grid) return;

    const flashList = products.filter(p => [14, 15, 25, 33, 49, 58, 66, 73].includes(p.id)).slice(0, 4);
    const displayList = flashList.length >= 4 ? flashList : products.slice(10, 14);

    grid.innerHTML = displayList.map(p => {
        const discountPct = 15 + (p.id % 15);
        const originalPrice = Math.round(p.price / (1 - discountPct / 100));
        const soldPct = 65 + (p.id % 30);

        return `
            <div class="product-card" onclick="openProductDetail(${p.id})">
                <span class="card-discount-badge">-${discountPct}%</span>
                <div class="product-img-wrap">
                    <img src="${p.image_url || getBrandFallback(p.brand)}"
                         alt="${p.name}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
                </div>
                <div class="product-info">
                    <div class="product-brand">${p.brand}</div>
                    <div class="product-name">${p.name}</div>
                    <div class="card-price-row">
                        <span class="product-price">${fmt(p.price)}</span>
                        <span class="card-original-price">${fmt(originalPrice)}</span>
                    </div>
                    <div class="card-flash-progress">
                        <div class="progress-bar-bg">
                            <div class="progress-bar-fill" style="width:${soldPct}%"></div>
                        </div>
                        <div class="progress-text">
                            <span>🔥 Đã bán ${soldPct}%</span>
                            <span style="color:#16a34a">Trả góp 0%</span>
                        </div>
                    </div>
                </div>
                ${getProductAddBtnHtml(p)}
            </div>
        `;
    }).join('');
}

// 2. Sản phẩm mới ra mắt (New Arrivals)
function renderHomeNewArrivals(products) {
    const grid = $('#home-new-grid');
    if (!grid) return;

    const newIds = [1, 21, 41, 66];
    let newItems = products.filter(p => newIds.includes(p.id));
    if (newItems.length < 4) newItems = products.slice(0, 4);

    grid.innerHTML = newItems.map(p => `
        <div class="product-card" onclick="openProductDetail(${p.id})">
            <span class="card-tag-badge">✨ Mới ra mắt</span>
            <div class="product-img-wrap">
                <img src="${p.image_url || getBrandFallback(p.brand)}"
                     alt="${p.name}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
            </div>
            <div class="product-info">
                <div class="product-brand">${p.brand}</div>
                <div class="product-name">${p.name}</div>
                <div class="product-price">${fmt(p.price)}</div>
                ${getProductStockHtml(p)}
            </div>
            ${getProductAddBtnHtml(p)}
        </div>
    `).join('');
}

// 3. Điện thoại bán chạy (Best Sellers)
function renderHomeBestSellers(products) {
    const grid = $('#home-bestseller-grid');
    if (!grid) return;

    const bestIds = [9, 28, 50, 88];
    let bestItems = products.filter(p => bestIds.includes(p.id));
    if (bestItems.length < 4) bestItems = products.slice(4, 8);

    grid.innerHTML = bestItems.map((p, idx) => `
        <div class="product-card" onclick="openProductDetail(${p.id})">
            <span class="card-tag-badge" style="background:#ea580c">★ Top ${idx + 1} Bán chạy</span>
            <div class="product-img-wrap">
                <img src="${p.image_url || getBrandFallback(p.brand)}"
                     alt="${p.name}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
            </div>
            <div class="product-info">
                <div class="product-brand">${p.brand}</div>
                <div class="product-name">${p.name}</div>
                <div class="product-price">${fmt(p.price)}</div>
                ${getProductStockHtml(p)}
            </div>
            ${getProductAddBtnHtml(p)}
        </div>
    `).join('');
}

async function renderHomeFeatured() {
    state.products = await fetchProducts();
    
    // Render 3 khối sản phẩm trang chủ
    renderHomeFlashSale(state.products);
    renderHomeNewArrivals(state.products);
    renderHomeBestSellers(state.products);

    // Khởi tạo slider và countdown timer
    initHeroSlider();
    initCountdown();
}

function applyFilter(brand) {
    state.filter = brand;
    $$('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.brand === brand));
    $$('.nav-link[data-brand]').forEach(l => l.classList.toggle('active', l.dataset.brand === brand));
    
    // Nếu chọn 1 thương hiệu cụ thể, bỏ active ở nút "Tất cả máy"
    if (brand !== 'Tất cả') {
        const allLink = $('.nav-link[data-page="products"][data-brand="Tất cả"]');
        if (allLink) allLink.classList.remove('active');
    }

    const heading = $('#products-heading');
    if (heading) {
        heading.textContent = brand === 'Tất cả' ? 'Tất cả sản phẩm' : `Điện thoại ${brand === 'Apple' ? 'Apple (iPhone)' : brand}`;
    }

    updateProductView();
}

function applySort(order) {
    state.sort = order;
    updateProductView();
}

function updateProductView() {
    // 1. Lọc theo thương hiệu
    let filtered = state.filter === 'Tất cả'
        ? [...state.products]
        : state.products.filter(p => p.brand === state.filter);

    // 2. Lọc theo giá
    if (state.priceMin > 0 || state.priceMax > 0) {
        filtered = filtered.filter(p => {
            const price = Number(p.price);
            const aboveMin = state.priceMin === 0 || price >= state.priceMin;
            const belowMax = state.priceMax === 0 || price <= state.priceMax;
            return aboveMin && belowMax;
        });
    }

    // 3. Sắp xếp
    if (state.sort === 'asc') {
        filtered.sort((a, b) => a.price - b.price);
    } else if (state.sort === 'desc') {
        filtered.sort((a, b) => b.price - a.price);
    }

    // 4. Hiển thị số kết quả
    const countEl = $('#product-count');
    if (countEl) {
        countEl.style.display = 'block';
        countEl.innerHTML = `Tìm thấy <span>${filtered.length}</span> sản phẩm`;
    }

    renderGrid(filtered, 'product-grid');
}

// ============================================================
//  PRICE FILTER – Bộ lọc giá
// ============================================================

/**
 * Hiển thị giá dạng "X triệu" tiện lợi
 */
function fmtShort(n) {
    if (n === 0) return '';
    if (n >= 1000000) return (n / 1000000).toLocaleString('vi-VN', { maximumFractionDigits: 0 }) + ' triệu';
    return (n / 1000).toLocaleString('vi-VN') + ' ngàn';
}

/**
 * Cập nhật phần hiển thị giá và nút reset
 */
function updatePriceDisplay() {
    const displayEl = $('#price-display');
    const resetBtn  = $('#price-reset-btn');
    const min = state.priceMin, max = state.priceMax;

    if (min === 0 && max === 0) {
        if (displayEl) { displayEl.textContent = 'Tất cả mức giá'; displayEl.classList.remove('show'); }
        if (resetBtn)  resetBtn.style.display = 'none';
    } else {
        let label = '';
        if (min > 0 && max > 0) label = `${fmtShort(min)} – ${fmtShort(max)}`;
        else if (min > 0)       label = `Từ ${fmtShort(min)}`;
        else                    label = `Đến ${fmtShort(max)}`;
        if (displayEl) { displayEl.textContent = label; displayEl.classList.add('show'); }
        if (resetBtn)  resetBtn.style.display = 'inline-flex';
    }
}

/**
 * Áp dụng preset giá nhanh
 */
function applyPricePreset(btn, min, max) {
    state.priceMin = min;
    state.priceMax = max;

    // Xóa input tùy chỉnh
    const minInp = $('#price-min'), maxInp = $('#price-max');
    if (minInp) minInp.value = '';
    if (maxInp) maxInp.value = '';

    // Active state của preset buttons
    $$('.price-preset-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    updatePriceDisplay();
    updateProductView();
}

/**
 * Người dùng nhập giá tùy chỉnh → bỏ active preset
 */
function onPriceInputChange() {
    $$('.price-preset-btn').forEach(b => b.classList.remove('active'));
}

/**
 * Áp dụng khoảng giá tùy chỉnh
 */
function applyCustomPrice() {
    const minVal = parseInt($('#price-min')?.value || '0', 10) || 0;
    const maxVal = parseInt($('#price-max')?.value || '0', 10) || 0;

    if (maxVal > 0 && minVal > maxVal) {
        showToast('Giá "Từ" không được lớn hơn giá "Đến"!', 'error');
        return;
    }

    state.priceMin = minVal;
    state.priceMax = maxVal;
    $$('.price-preset-btn').forEach(b => b.classList.remove('active'));

    updatePriceDisplay();
    updateProductView();

    if (minVal > 0 || maxVal > 0) {
        showToast(`Áp dụng lọc giá thành công!`, 'success');
    }
}

/**
 * Xóa bộ lọc giá
 */
function resetPriceFilter() {
    state.priceMin = 0;
    state.priceMax = 0;

    const minInp = $('#price-min'), maxInp = $('#price-max');
    if (minInp) minInp.value = '';
    if (maxInp) maxInp.value = '';

    $$('.price-preset-btn').forEach(b => b.classList.remove('active'));
    const firstPreset = $('.price-preset-btn');
    if (firstPreset) firstPreset.classList.add('active');

    updatePriceDisplay();
    updateProductView();
}

function openProductDetail(id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;

    currentDetailProduct = p;

    // Reset installment state for current product
    instState.productId   = id;
    instState.method      = 'finance';
    instState.packageType = 'zero';
    instState.term        = 6;
    instState.downpayPct  = 20;

    const colors = getProductColorOptions(p);
    const storages = getProductStorageOptions(p);
    const currCapMatch = p.name.match(/\b(64GB|128GB|256GB|512GB|1TB|2TB)\b/i);
    const defaultStorage = currCapMatch ? currCapMatch[1].toUpperCase() : (storages[0] || '256GB');

    if (!currentDetailVariant.color || currentDetailVariant.productId !== id) {
        currentDetailVariant.color = colors[0]?.name || 'Tiêu chuẩn';
    }
    currentDetailVariant.storage = defaultStorage;
    currentDetailVariant.productId = id;

    navigateTo('detail');
    const d = $('#page-detail');

    // Tách description thành danh sách tính năng
    const descParts = (p.description || '').split(',').map(s => s.trim()).filter(Boolean);

    d.innerHTML = `
        <div class="section" style="max-width:960px">
            <button onclick="navigateTo('products')" class="detail-back-btn">
                ← Quay lại danh sách
            </button>
            <div class="detail-layout">
                <!-- Ảnh sản phẩm -->
                <div class="detail-img-wrap">
                    <img id="detail-main-img" src="${p.image_url || getBrandFallback(p.brand)}"
                         alt="${p.name}" referrerpolicy="no-referrer"
                         onerror="this.onerror=null;this.src=getBrandFallback('${p.brand}')">
                    <div class="detail-badge-brand">${p.brand}</div>
                </div>

                <!-- Thông tin -->
                <div class="detail-info">
                    <div class="detail-brand-label">${p.brand}</div>
                    <h1 class="detail-name">${p.name}</h1>

                    <div class="detail-price-row">
                        <div class="detail-price">${fmt(p.price)}</div>
                        ${p.is_locked ? `
                            <div class="detail-stock-badge locked">
                                <span class="stock-dot" style="background:#d97706"></span>
                                🔒 Đang có khách giữ (Tạm khóa)
                            </div>
                        ` : (p.is_locked_by_me ? `
                            <div class="detail-stock-badge my-lock">
                                <span class="stock-dot" style="background:#16a34a"></span>
                                ⏱️ Bạn đang giữ máy cuối trong giỏ
                            </div>
                        ` : (p.stock_quantity === 1 ? `
                            <div class="detail-stock-badge urgent">
                                <span class="stock-dot" style="background:#ea580c"></span>
                                ⚡ Chỉ còn 1 máy duy nhất!
                            </div>
                        ` : `
                            <div class="detail-stock-badge ${p.stock_quantity > 0 ? 'in' : 'out'}">
                                <span class="stock-dot"></span>
                                ${p.stock_quantity > 0 ? `Còn ${p.stock_quantity} máy` : 'Tạm hết hàng'}
                            </div>
                        `))}
                    </div>

                    <!-- BỘ CHỌN DUNG LƯỢNG & MÀU SẮC -->
                    <div class="detail-variants">
                        <!-- Chọn Dung lượng -->
                        <div class="variant-picker-group">
                            <div class="variant-header">
                                <span>Dung lượng bộ nhớ:</span>
                                <strong id="selected-storage-label">${currentDetailVariant.storage}</strong>
                            </div>
                            <div class="variant-storage-list">
                                ${storages.map(st => {
                                    const variantP = getVariantForStorage(p, st);
                                    const isActive = (st === currentDetailVariant.storage);
                                    return `
                                        <button type="button" 
                                            class="storage-pill ${isActive ? 'active' : ''}" 
                                            onclick="selectProductStorage('${st}')">
                                            <span class="storage-size">${st}</span>
                                            <span class="storage-price-hint">${fmt(variantP.price)}</span>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>

                        <!-- Chọn Màu sắc -->
                        <div class="variant-picker-group">
                            <div class="variant-header">
                                <span>Màu sắc:</span>
                                <strong id="selected-color-label">${currentDetailVariant.color}</strong>
                            </div>
                            <div class="variant-color-list">
                                ${colors.map(c => {
                                    const isActive = (c.name === currentDetailVariant.color);
                                    return `
                                        <button type="button" 
                                            class="color-pill ${isActive ? 'active' : ''}" 
                                            onclick="selectProductColor('${c.name}')"
                                            title="${c.name}">
                                            <span class="color-dot-indicator" style="background:${c.hex}"></span>
                                            <span class="color-pill-name">${c.name}</span>
                                            <span class="color-check-icon">✓</span>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>

                    ${descParts.length > 0 ? `
                    <div class="detail-specs">
                        <div class="detail-specs-title">✦ Thông số nổi bật</div>
                        <ul class="detail-specs-list">
                            ${descParts.map(s => `<li>${s}</li>`).join('')}
                        </ul>
                    </div>` : ''}

                    ${p.is_locked ? `
                    <div class="detail-lock-alert">
                        <div class="lock-alert-icon">🔒</div>
                        <div class="lock-alert-text">
                            <strong>Chiếc máy cuối cùng đang được giữ trong giỏ hàng:</strong>
                            Hiện một khách hàng khác đã đưa máy này vào giỏ hàng. Nếu khách không thanh toán hoặc xóa khỏi giỏ, máy sẽ tự động mở lại cho bạn đặt mua ngay!
                        </div>
                    </div>` : ''}

                    <div class="detail-actions">
                        ${p.is_locked ? `
                            <button class="btn-add-cart detail-add-cart btn-cart-locked" id="btn-detail-add-cart" disabled>
                                🔒 Đang tạm khóa (Có người giữ)
                            </button>
                        ` : (p.is_locked_by_me ? `
                            <button class="btn-add-cart detail-add-cart btn-cart-mine" id="btn-detail-add-cart" onclick="navigateTo('cart')">
                                ✓ Đang có trong giỏ hàng của bạn →
                            </button>
                        ` : `
                            <button class="btn-add-cart detail-add-cart" id="btn-detail-add-cart"
                                onclick="addToCart(currentDetailProduct, currentDetailVariant.color, currentDetailVariant.storage)"
                                ${p.stock_quantity === 0 ? 'disabled' : ''}>
                                ${p.stock_quantity === 0 ? '🚫 Tạm hết hàng' : '+ Thêm vào giỏ hàng'}
                            </button>
                        `)}
                        <button class="btn-detail-installment" onclick="scrollToInstallment()">
                            💳 Mua trả góp 0%
                        </button>
                        <button class="btn-detail-outline" onclick="navigateTo('products')">
                            Xem sản phẩm khác
                        </button>
                    </div>

                    <div class="detail-meta">
                        <div class="detail-meta-row"><span>Thương hiệu</span><span>${p.brand}</span></div>
                        <div class="detail-meta-row">
                            <span>Tình trạng kho</span>
                            <span style="color:${p.stock_quantity > 0 ? 'var(--success)' : 'var(--accent)'}">
                                ${p.stock_quantity > 0 ? `Còn hàng (${p.stock_quantity} sản phẩm)` : 'Hết hàng'}
                            </span>
                        </div>
                        <div class="detail-meta-row"><span>Bảo hành</span><span>12 tháng chính hãng</span></div>
                        <div class="detail-meta-row"><span>Xuất xứ</span><span>Chính hãng (LL/A)</span></div>
                        <div class="detail-meta-row"><span>Thanh toán</span><span>COD hoặc Trả góp linh hoạt</span></div>
                    </div>
                </div>
            </div>

            <!-- Khối trả góp điện thoại -->
            ${renderInstallmentCalculator(p)}
        </div>
    `;

    updateInstallmentCalculation();
}

// ============================================================
//  KHỐI TÍNH NĂNG TRẢ GÓP ĐIỆN THOẠI (INSTALLMENT CALCULATOR)
// ============================================================

function renderInstallmentCalculator(p) {
    return `
        <div class="installment-container" id="installment-section">
            <div class="installment-box">
                <div class="installment-header">
                    <div class="installment-header-left">
                        <span class="installment-badge">💡 Mua sắm thông minh</span>
                        <h3 class="installment-title">Ước tính trả góp điện thoại</h3>
                        <p class="installment-sub">Tính toán nhanh số tiền trả góp hàng tháng, chọn kỳ hạn và phương thức linh hoạt</p>
                    </div>
                    <div class="installment-header-promo">
                        <span class="promo-tag">🔥 Hỗ trợ Trả góp 0% Lãi suất</span>
                    </div>
                </div>

                <!-- 1. Hình thức trả góp -->
                <div class="inst-label">1. Hình thức trả góp:</div>
                <div class="installment-methods">
                    <div class="method-tab active" id="tab-finance">
                        <div class="method-icon">🏢</div>
                        <div class="method-info">
                            <div class="method-name">Công ty tài chính (Duyệt qua CCCD)</div>
                            <div class="method-desc">Home Credit, FE Credit, HD Saison • Duyệt nhanh bằng CCCD gắn chip, không giữ thẻ</div>
                        </div>
                    </div>
                </div>

                <!-- Gói lãi suất (dành cho công ty tài chính) -->
                <div class="installment-package-box" id="package-selector">
                    <label class="inst-label">Chương trình ưu đãi tài chính:</label>
                    <div class="package-grid">
                        <div class="package-btn ${instState.packageType === 'zero' ? 'active' : ''}"
                             id="pkg-zero" onclick="setInstallmentPackage('zero')">
                            <span class="package-btn-badge">Đề xuất</span>
                            <strong>⭐ Gói Trả Góp 0% Lãi Suất</strong>
                            <span class="inst-btn-sub">Lãi suất 0%/tháng • Áp dụng ưu đãi đặc biệt tại PhiShop</span>
                        </div>
                        <div class="package-btn ${instState.packageType === 'standard' ? 'active' : ''}"
                             id="pkg-standard" onclick="setInstallmentPackage('standard')">
                            <strong>Gói Tiêu Chuẩn Linh Hoạt</strong>
                            <span class="inst-btn-sub">Lãi suất phẳng 1.49%/tháng • Tỷ lệ duyệt hồ sơ 99%</span>
                        </div>
                    </div>
                </div>

                <!-- 2. Lựa chọn kỳ hạn (Số tháng) -->
                <div class="installment-group">
                    <label class="inst-label">2. Chọn kỳ hạn vay (Số tháng):</label>
                    <div class="inst-pills">
                        <button class="term-btn ${instState.term === 3 ? 'active' : ''}" onclick="setInstallmentTerm(3)">3 tháng</button>
                        <button class="term-btn ${instState.term === 6 ? 'active' : ''}" onclick="setInstallmentTerm(6)">6 tháng <span class="pill-rec">Phổ biến</span></button>
                        <button class="term-btn ${instState.term === 9 ? 'active' : ''}" onclick="setInstallmentTerm(9)">9 tháng</button>
                        <button class="term-btn ${instState.term === 12 ? 'active' : ''}" onclick="setInstallmentTerm(12)">12 tháng</button>
                    </div>
                </div>

                <!-- 3. Lựa chọn mức trả trước -->
                <div class="installment-group">
                    <div class="inst-label-row">
                        <label class="inst-label" style="margin-bottom:0">3. Chọn mức trả trước:</label>
                        <span class="inst-downpay-value" id="inst-downpay-display">20%</span>
                    </div>
                    <div class="inst-pills">
                        <button class="downpay-btn ${instState.downpayPct === 0 ? 'active' : ''}" onclick="setInstallmentDownpay(0)">0% (Trả trước 0đ)</button>
                        <button class="downpay-btn ${instState.downpayPct === 20 ? 'active' : ''}" onclick="setInstallmentDownpay(20)">20%</button>
                        <button class="downpay-btn ${instState.downpayPct === 30 ? 'active' : ''}" onclick="setInstallmentDownpay(30)">30%</button>
                        <button class="downpay-btn ${instState.downpayPct === 50 ? 'active' : ''}" onclick="setInstallmentDownpay(50)">50%</button>
                    </div>
                </div>

                <!-- 4. Bảng kết quả hiển thị chi tiết cho khách hàng -->
                <div class="installment-result-card">
                    <div class="result-highlight">
                        <div class="result-highlight-label">SỐ TIỀN CẦN ĐÓNG MỖI THÁNG (Mtháng)</div>
                        <div class="result-monthly-payment" id="res-monthly-payment">0 đ / tháng</div>
                        <div class="result-term-notice" id="res-term-notice">Góp trong 6 tháng • Lãi suất 0%</div>
                    </div>

                    <div class="result-details-grid">
                        <div class="res-item">
                            <span class="res-item-label">Giá niêm yết sản phẩm:</span>
                            <span class="res-item-val" id="res-product-price">0 đ</span>
                        </div>
                        <div class="res-item">
                            <span class="res-item-label">Số tiền trả trước:</span>
                            <span class="res-item-val highlight" id="res-downpay-amount">0 đ</span>
                        </div>
                        <div class="res-item">
                            <span class="res-item-label">Tiền gốc cần trả góp (Pgốc):</span>
                            <span class="res-item-val" id="res-principal-amount">0 đ</span>
                        </div>
                        <div class="res-item">
                            <span class="res-item-label">Lãi suất áp dụng:</span>
                            <span class="res-item-val" id="res-interest-rate">0% / tháng</span>
                        </div>
                        <div class="res-item">
                            <span class="res-item-label">Tổng tiền lãi phát sinh (Tlãi):</span>
                            <span class="res-item-val" id="res-total-interest">0 đ</span>
                        </div>
                        <div class="res-item">
                            <span class="res-item-label">Số tiền còn lại cần trả góp (Gốc + Lãi):</span>
                            <span class="res-item-val bold" id="res-total-repay">0 đ</span>
                        </div>
                    </div>

                    <!-- Giấy tờ cần chuẩn bị -->
                    <div class="inst-documents-box">
                        <div class="docs-icon" id="res-docs-icon">📄</div>
                        <div class="docs-content">
                            <div class="docs-title" id="res-docs-title">Giấy tờ & Điều kiện chuẩn bị:</div>
                            <div class="docs-text" id="res-docs-text">
                                • Căn cước công dân (CCCD) gắn chip chính chủ còn hạn (từ 20 - 60 tuổi).<br>
                                • Duyệt hồ sơ nhanh chóng trong 15 - 30 phút, không cần thế chấp tài sản.
                            </div>
                        </div>
                    </div>

                    <!-- Nút bấm hành động -->
                    <div class="inst-cta-row">
                        <button class="btn-inst-apply" onclick="openInstallmentModal(false)">
                            📝 Đăng ký trả góp ngay
                        </button>
                        <button class="btn-inst-consult" onclick="openInstallmentModal(true)">
                            📞 Nhận tư vấn trả góp miễn phí
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function updateInstallmentCalculation() {
    const p = currentDetailProduct || state.products.find(x => x.id === instState.productId);
    if (!p) return;

    const price = Number(p.price) || 0;
    const downpayAmount = Math.round(price * (instState.downpayPct / 100));
    const pGoc = price - downpayAmount;

    // Lãi suất
    const rate = (instState.packageType === 'zero') ? 0 : 0.0149;

    // Tổng tiền lãi = P_gốc * Lãi suất hàng tháng * Số tháng
    const totalInterest = Math.round(pGoc * rate * instState.term);
    
    // Tổng số tiền trả góp = P_gốc + T_lãi
    const totalRepay = pGoc + totalInterest;

    // Số tiền cần đóng mỗi tháng = (P_gốc + T_lãi) / Số tháng (làm tròn VNĐ)
    const monthlyPayment = instState.term > 0 ? Math.round(totalRepay / instState.term) : 0;

    // Cập nhật DOM
    const elMonthly = $('#res-monthly-payment');
    if (elMonthly) elMonthly.textContent = `${fmt(monthlyPayment)} / tháng`;

    const elNotice = $('#res-term-notice');
    if (elNotice) {
        const rateText = rate === 0 ? 'Lãi suất 0% (Ưu đãi)' : 'Lãi suất 1.49%/tháng';
        elNotice.textContent = `Góp ${instState.term} tháng qua Công ty tài chính • ${rateText}`;
    }

    const elPrice = $('#res-product-price');
    if (elPrice) elPrice.textContent = fmt(price);

    const elDown = $('#res-downpay-amount');
    if (elDown) elDown.textContent = `${fmt(downpayAmount)} (${instState.downpayPct}%)`;

    const elDownDisplay = $('#inst-downpay-display');
    if (elDownDisplay) elDownDisplay.textContent = `${instState.downpayPct}% (${fmt(downpayAmount)})`;

    const elGoc = $('#res-principal-amount');
    if (elGoc) elGoc.textContent = fmt(pGoc);

    const elRate = $('#res-interest-rate');
    if (elRate) elRate.textContent = rate === 0 ? '0% / tháng (Miễn phí lãi)' : '1.49% / tháng (Lãi phẳng)';

    const elInterest = $('#res-total-interest');
    if (elInterest) elInterest.textContent = fmt(totalInterest);

    const elTotalRepay = $('#res-total-repay');
    if (elTotalRepay) elTotalRepay.textContent = fmt(totalRepay);

    // Cập nhật giấy tờ
    const elDocsIcon = $('#res-docs-icon');
    const elDocsTitle = $('#res-docs-title');
    const elDocsText = $('#res-docs-text');
    if (elDocsText) {
        if (elDocsIcon) elDocsIcon.textContent = '📄';
        if (elDocsTitle) elDocsTitle.textContent = 'Giấy tờ & Điều kiện qua công ty tài chính:';
        elDocsText.innerHTML = `
            • Căn cước công dân (CCCD) gắn chip chính chủ còn hiệu lực (Độ tuổi từ 20 đến 60 tuổi).<br>
            • Bằng lái xe hoặc hóa đơn điện thoại/tiện ích (nếu khoản vay trên 15 triệu để tăng tỷ lệ duyệt).<br>
            • Thời gian duyệt hồ sơ cực nhanh trong 15 – 30 phút, nhận máy ngay tại cửa hàng hoặc giao tận nơi.
        `;
    }

    const pkgBox = $('#package-selector');
    if (pkgBox) {
        $('#pkg-zero')?.classList.toggle('active', instState.packageType === 'zero');
        $('#pkg-standard')?.classList.toggle('active', instState.packageType === 'standard');
    }

    $$('.term-btn').forEach(btn => {
        const t = parseInt(btn.getAttribute('onclick')?.match(/\d+/)?.[0] || '0');
        btn.classList.toggle('active', t === instState.term);
    });

    $$('.downpay-btn').forEach(btn => {
        const d = parseInt(btn.getAttribute('onclick')?.match(/\d+/)?.[0] || '0');
        btn.classList.toggle('active', d === instState.downpayPct);
    });
}

function setInstallmentMethod(m) {
    instState.method = 'finance';
    updateInstallmentCalculation();
}

function setInstallmentPackage(pkg) {
    instState.packageType = pkg;
    updateInstallmentCalculation();
}

function setInstallmentTerm(t) {
    instState.term = t;
    updateInstallmentCalculation();
}

function setInstallmentDownpay(pct) {
    instState.downpayPct = pct;
    updateInstallmentCalculation();
}

function scrollToInstallment() {
    const el = $('#installment-section');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
}

// ============================================================
//  CLIENT VALIDATION & SANITIZATION HELPERS (LAYER 1)
// ============================================================
function cleanClientInput(val) {
    if (typeof val !== 'string') return '';
    return val.replace(/<[^>]*>/g, '').trim();
}

function validateFullName(name) {
    const clean = cleanClientInput(name);
    if (!clean) return 'Vui lòng nhập họ và tên.';
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length < 2) return 'Họ và tên cần có ít nhất 2 từ.';
    const regex = /^[a-zA-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠàáâãèéêìíòóôõùúăđĩũơƯĂẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼỀỀỂưăạảấầẩẫậắằẳẵặẹẻẽềềểỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪễệỉịọỏốồổỗộớờởỡợụủứừỬỮỰỲỴÝỶỸửữựỳỵỷỹ\s]+$/;
    if (!regex.test(clean)) return 'Họ và tên không chứa số hoặc ký tự đặc biệt.';
    return '';
}

function validateVNPhone(phone) {
    const clean = cleanClientInput(phone).replace(/[\s.-]/g, '');
    if (!clean) return 'Vui lòng nhập số điện thoại liên hệ.';
    const regex = /^(0|\+84)(3[2-9]|5[25689]|7[06-9]|8[1-9]|9[0-9])[0-9]{7}$/;
    if (!regex.test(clean)) return 'Số điện thoại không đúng (phải gồm 10 số di động VN, ví dụ 0901234567).';
    return '';
}

function validateEmail(email) {
    const clean = cleanClientInput(email);
    if (!clean) return 'Vui lòng nhập địa chỉ email.';
    const regex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!regex.test(clean)) return 'Định dạng email chưa đúng (ví dụ: hotro@phishop.vn).';
    return '';
}

function validateIdCard(idCard) {
    const clean = cleanClientInput(idCard).replace(/\s/g, '');
    if (!clean) return 'Vui lòng nhập số CCCD để xét duyệt hồ sơ.';
    if (!/^[0-9]{9}$|^[0-9]{12}$/.test(clean)) return 'Số CCCD phải gồm đúng 12 chữ số (hoặc 9 số CMND cũ).';
    return '';
}

function setFieldError(inputEl, errorEl, msg) {
    if (!inputEl) return;
    if (msg) {
        inputEl.classList.add('is-invalid');
        inputEl.classList.remove('is-valid');
        if (errorEl) {
            errorEl.textContent = msg;
            errorEl.classList.add('show');
        }
    } else {
        inputEl.classList.remove('is-invalid');
        inputEl.classList.add('is-valid');
        if (errorEl) {
            errorEl.textContent = '';
            errorEl.classList.remove('show');
        }
    }
}

function openInstallmentModal(isConsult = false) {
    const p = state.products.find(x => x.id === instState.productId);
    if (!p) return;

    const price = Number(p.price) || 0;
    const downpayAmount = Math.round(price * (instState.downpayPct / 100));
    const pGoc = price - downpayAmount;
    const rate = (instState.packageType === 'zero') ? 0 : 0.0149;
    const totalInterest = Math.round(pGoc * rate * instState.term);
    const totalRepay = pGoc + totalInterest;
    const monthlyPayment = Math.round(totalRepay / instState.term);

    const methodName = 'Công ty tài chính';
    const modal = $('#modal');
    const overlay = $('#modal-overlay');

    const defaultName = state.user?.full_name || '';

    modal.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <h2 style="font-size:20px;font-weight:800;color:var(--black);margin:0">
                ${isConsult ? '📞 Nhận tư vấn trả góp' : '📝 Đăng ký hồ sơ trả góp'}
            </h2>
            <button onclick="closeModal()" style="font-size:22px;color:var(--gray-400);line-height:1">✕</button>
        </div>
        <p class="modal-sub" style="margin-bottom:16px">
            ${isConsult ? 'Để lại thông tin để chuyên viên PhiShop tư vấn gói trả góp phù hợp nhất cho bạn' : 'Điền thông tin để duyệt hồ sơ online nhanh chóng trong 15 phút'}
        </p>

        <!-- Tóm tắt gói trả góp đã chọn -->
        <div class="inst-modal-summary">
            <div class="inst-modal-product">${p.name}</div>
            ${currentDetailVariant.color || currentDetailVariant.storage ? `
            <div class="inst-modal-detail-row" style="background:#f1f5f9;padding:5px 8px;border-radius:6px;margin:4px 0">
                <span>Phiên bản chọn mua:</span>
                <strong style="color:#0f172a">${[currentDetailVariant.color, currentDetailVariant.storage].filter(Boolean).join(' • ')}</strong>
            </div>` : ''}
            <div class="inst-modal-detail-row">
                <span>Hình thức:</span>
                <strong>${methodName}</strong>
            </div>
            <div class="inst-modal-detail-row">
                <span>Kỳ hạn trả góp:</span>
                <strong>${instState.term} tháng</strong>
            </div>
            <div class="inst-modal-detail-row">
                <span>Số tiền trả trước:</span>
                <strong style="color:#0284c7">${fmt(downpayAmount)} (${instState.downpayPct}%)</strong>
            </div>
            <div class="inst-modal-detail-row">
                <span>Góp mỗi tháng:</span>
                <strong style="color:var(--accent);font-size:15px">${fmt(monthlyPayment)} / tháng</strong>
            </div>
        </div>

        <div class="form-error" id="inst-form-error" style="display:none;margin-bottom:12px"></div>

        <!-- 1. Họ và tên -->
        <div class="form-group" style="margin-bottom:12px">
            <label style="font-size:12.5px;font-weight:700">Họ và tên *</label>
            <input type="text" id="inst-inp-name" value="${defaultName}" placeholder="Ví dụ: Nguyễn Văn An" autocomplete="name">
            <div class="field-error-msg" id="err-inst-name"></div>
        </div>

        <!-- 2. SĐT & CCCD -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
            <div class="form-group" style="margin-bottom:0">
                <label style="font-size:12.5px;font-weight:700">Số điện thoại *</label>
                <input type="tel" id="inst-inp-phone" placeholder="0901234567" autocomplete="tel">
                <div class="field-error-msg" id="err-inst-phone"></div>
            </div>
            <div class="form-group" style="margin-bottom:0">
                <label style="font-size:12.5px;font-weight:700">Số CCCD (12 chữ số) *</label>
                <input type="text" id="inst-inp-id" placeholder="079204001234">
                <div class="field-error-msg" id="err-inst-id"></div>
            </div>
        </div>

        <!-- 3. Địa chỉ -->
        <div class="form-group" style="margin-bottom:16px">
            <label style="font-size:12.5px;font-weight:700">Địa chỉ / Khu vực nhận máy</label>
            <input type="text" id="inst-inp-addr" placeholder="Số nhà, tên đường, phường/xã, quận/huyện">
            <div class="field-error-msg" id="err-inst-addr"></div>
        </div>

        <button class="btn-form-submit" id="btn-submit-inst" style="background:var(--accent)" onclick="submitInstallmentApplication(${isConsult})">
            ${isConsult ? 'Gửi yêu cầu tư vấn' : 'Xác nhận nộp hồ sơ duyệt ngay'}
        </button>
    `;

    overlay.classList.add('open');

    // Gắn Real-time Validation (Lớp Front-end)
    const inpName  = $('#inst-inp-name');
    const inpPhone = $('#inst-inp-phone');
    const inpId    = $('#inst-inp-id');

    inpName?.addEventListener('input', () => {
        setFieldError(inpName, $('#err-inst-name'), validateFullName(inpName.value));
    });
    inpPhone?.addEventListener('input', () => {
        setFieldError(inpPhone, $('#err-inst-phone'), validateVNPhone(inpPhone.value));
    });
    inpId?.addEventListener('input', () => {
        setFieldError(inpId, $('#err-inst-id'), validateIdCard(inpId.value));
    });
}

async function submitInstallmentApplication(isConsult) {
    const inpName  = $('#inst-inp-name');
    const inpPhone = $('#inst-inp-phone');
    const inpId    = $('#inst-inp-id');
    const inpAddr  = $('#inst-inp-addr');
    const errSummary = $('#inst-form-error');

    // 1. Lớp Front-end Validate: Bắt lỗi ngay tại Client
    const errName  = validateFullName(inpName?.value);
    const errPhone = validateVNPhone(inpPhone?.value);
    const errId    = validateIdCard(inpId?.value);

    setFieldError(inpName,  $('#err-inst-name'),  errName);
    setFieldError(inpPhone, $('#err-inst-phone'), errPhone);
    setFieldError(inpId,    $('#err-inst-id'),    errId);

    if (errName || errPhone || errId) {
        if (errSummary) {
            errSummary.textContent = 'Vui lòng kiểm tra và sửa lại các trường thông tin có viền đỏ.';
            errSummary.style.display = 'block';
        }
        return;
    }
    if (errSummary) errSummary.style.display = 'none';

    // 2. Chuẩn hóa Payload và Sanitize sạch sẽ trước khi gửi
    const p = state.products.find(x => x.id === instState.productId) || { price: 20000000, id: instState.productId, name: 'Điện thoại' };
    const price = Number(p.price);
    const downpayAmount = Math.round(price * (instState.downpayPct / 100));

    const payload = {
        product_id: parseInt(p.id, 10),
        customer_name: cleanClientInput(inpName.value),
        phone: cleanClientInput(inpPhone.value).replace(/[\s.-]/g, ''),
        id_card: cleanClientInput(inpId ? inpId.value : ''),
        address: cleanClientInput(inpAddr ? inpAddr.value : ''),
        method: instState.method,
        term_months: parseInt(instState.term, 10),
        prepaid_percent: parseFloat(instState.downpayPct),
        package_type: instState.packageType
    };

    const submitBtn = $('#btn-submit-inst');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang xử lý hồ sơ...';
    }

    try {
        // 3. Gửi Request lên Back-end API
        const res = await fetch(`${API}/installments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(state.token ? { 'Authorization': `Bearer ${state.token}` } : {})
            },
            body: JSON.stringify(payload)
        });

        const data = await res.json();

        // 4. Quản lý trạng thái và Error Handling từ Server
        if (!res.ok || !data.success) {
            // Lớp Back-end trả về HTTP Status 400: ánh xạ từng lỗi vào form
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = isConsult ? 'Gửi yêu cầu tư vấn' : 'Xác nhận nộp hồ sơ duyệt ngay';
            }

            if (data.errors) {
                if (data.errors.customer_name) setFieldError(inpName,  $('#err-inst-name'),  data.errors.customer_name);
                if (data.errors.phone)         setFieldError(inpPhone, $('#err-inst-phone'), data.errors.phone);
                if (data.errors.id_card)       setFieldError(inpId,    $('#err-inst-id'),    data.errors.id_card);
                if (data.errors.address)       setFieldError(inpAddr,  $('#err-inst-addr'),  data.errors.address);
            }

            if (errSummary) {
                errSummary.textContent = data.message || 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.';
                errSummary.style.display = 'block';
            }
            return;
        }

        // 5. Lưu thành công (HTTP Status 201): Hiển thị thông báo thành công chuẩn xác
        const modal = $('#modal');
        const r = data.data;

        modal.innerHTML = `
            <div style="text-align:center;padding:20px 10px">
                <div style="font-size:54px;margin-bottom:14px">🎉</div>
                <h2 style="font-size:22px;font-weight:800;color:var(--black);margin-bottom:8px">
                    ${isConsult ? 'Đã gửi yêu cầu tư vấn thành công!' : 'Đã tiếp nhận hồ sơ trả góp!'}
                </h2>
                <div style="display:inline-block;background:#ecfdf5;color:#047857;font-weight:700;padding:6px 16px;border-radius:100px;font-size:13px;margin-bottom:16px;border:1px solid #a7f3d0">
                    Mã hồ sơ: <strong>#${r.application_code || ('TG' + r.id)}</strong>
                </div>
                <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;text-align:left;font-size:13px;line-height:1.6;margin-bottom:18px">
                    <div><strong>Họ tên:</strong> ${r.customer_name}</div>
                    <div><strong>SĐT liên hệ:</strong> ${r.phone}</div>
                    <div><strong>Sản phẩm:</strong> ${r.product_name || p.name}</div>
                    <div><strong>Kỳ hạn:</strong> ${r.term_months} tháng (${r.method === 'credit_card' ? 'Thẻ tín dụng 0%' : 'Công ty tài chính'})</div>
                    <div><strong>Trả trước:</strong> ${fmt(r.prepaid_amount)}</div>
                    <div><strong>Góp mỗi tháng:</strong> <strong style="color:#059669">${fmt(r.monthly_payment)}</strong></div>
                </div>
                <p style="font-size:13.5px;color:var(--gray-600);line-height:1.5;margin-bottom:20px">
                    Chuyên viên tài chính của <strong>PhiShop</strong> sẽ liên hệ qua số điện thoại <strong>${r.phone}</strong> trong vòng <strong>15 phút</strong> để hoàn tất thủ tục và giao máy.
                </p>
                <button class="btn-form-submit" style="background:var(--black);width:auto;padding:12px 32px;margin:0 auto" onclick="closeModal()">
                    Hoàn tất & Đóng
                </button>
            </div>
        `;

        showToast(`Đã lưu hồ sơ #${r.application_code || r.id} vào hệ thống!`, 'success');
    } catch (e) {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Xác nhận nộp hồ sơ duyệt ngay';
        }
        showToast('Có lỗi kết nối đến máy chủ, vui lòng thử lại sau.', 'error');
    }
}

// ============================================================
//  CUSTOMER SUPPORT / CONTACT MODAL (MODULE 4) - 2-LAYER VALIDATION
// ============================================================
function openContactModal() {
    const overlay = $('#modal-overlay');
    const modal = $('#modal');
    modal.innerHTML = `
        <h2>Trung tâm Hỗ trợ & CSKH PhiShop</h2>
        <p class="modal-sub">Gửi câu hỏi, yêu cầu bảo hành hoặc tư vấn sản phẩm</p>
        <div class="form-error" id="contact-form-error" style="display:none"></div>

        <div class="form-group">
            <label>Họ và tên *</label>
            <input type="text" id="contact-name" value="${state.user ? state.user.full_name : ''}" placeholder="Nguyễn Văn An" autocomplete="name">
            <div class="field-error-msg" id="err-contact-name"></div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="form-group">
                <label>Email *</label>
                <input type="email" id="contact-email" value="${state.user ? state.user.email : ''}" placeholder="hotro@phishop.vn" autocomplete="email">
                <div class="field-error-msg" id="err-contact-email"></div>
            </div>
            <div class="form-group">
                <label>Số điện thoại</label>
                <input type="tel" id="contact-phone" placeholder="0901234567" autocomplete="tel">
                <div class="field-error-msg" id="err-contact-phone"></div>
            </div>
        </div>

        <div class="form-group">
            <label>Chủ đề yêu cầu</label>
            <select id="contact-subject" style="width:100%;padding:10px 12px;border:1.5px solid var(--gray-200);border-radius:8px;font-family:inherit">
                <option value="Tư vấn mua trả góp 0%">Tư vấn mua trả góp 0%</option>
                <option value="Hỏi về thời gian giao hàng">Hỏi về thời gian giao hàng</option>
                <option value="Bảo hành & Đổi trả">Bảo hành & Đổi trả máy</option>
                <option value="Khiếu nại dịch vụ">Khiếu nại dịch vụ</option>
                <option value="Khác">Chủ đề khác</option>
            </select>
        </div>

        <div class="form-group">
            <label>Nội dung chi tiết *</label>
            <textarea id="contact-message" rows="4" style="width:100%;padding:10px 12px;border:1.5px solid var(--gray-200);border-radius:8px;font-family:inherit;resize:vertical" placeholder="Nhập câu hỏi hoặc nội dung bạn cần hỗ trợ (tối thiểu 10 ký tự)..."></textarea>
            <div class="field-error-msg" id="err-contact-message"></div>
        </div>

        <button class="btn-form-submit" id="btn-submit-contact" style="background:#2563eb" onclick="submitContactMessage()">
            Gửi yêu cầu hỗ trợ ngay
        </button>
    `;
    overlay.classList.add('open');

    // Real-time Event Listeners
    const inpName  = $('#contact-name');
    const inpEmail = $('#contact-email');
    const inpPhone = $('#contact-phone');
    const inpMsg   = $('#contact-message');

    inpName?.addEventListener('input', () => {
        setFieldError(inpName, $('#err-contact-name'), validateFullName(inpName.value));
    });
    inpEmail?.addEventListener('input', () => {
        setFieldError(inpEmail, $('#err-contact-email'), validateEmail(inpEmail.value));
    });
    inpPhone?.addEventListener('input', () => {
        const val = inpPhone.value.trim();
        setFieldError(inpPhone, $('#err-contact-phone'), val ? validateVNPhone(val) : '');
    });
    inpMsg?.addEventListener('input', () => {
        const val = inpMsg.value.trim();
        const err = !val ? 'Vui lòng nhập nội dung yêu cầu.' : (val.length < 10 ? 'Nội dung tối thiểu 10 ký tự.' : '');
        setFieldError(inpMsg, $('#err-contact-message'), err);
    });
}

async function submitContactMessage() {
    const inpName  = $('#contact-name');
    const inpEmail = $('#contact-email');
    const inpPhone = $('#contact-phone');
    const inpMsg   = $('#contact-message');
    const subject  = $('#contact-subject')?.value;
    const errSummary = $('#contact-form-error');

    // 1. Lớp Front-end Validate
    const errName  = validateFullName(inpName?.value);
    const errEmail = validateEmail(inpEmail?.value);
    const phoneVal = cleanClientInput(inpPhone?.value);
    const errPhone = phoneVal ? validateVNPhone(phoneVal) : '';
    const msgVal   = cleanClientInput(inpMsg?.value);
    const errMsg   = !msgVal ? 'Vui lòng nhập nội dung yêu cầu hỗ trợ.' : (msgVal.length < 10 ? 'Nội dung quá ngắn (tối thiểu 10 ký tự).' : '');

    setFieldError(inpName,  $('#err-contact-name'),  errName);
    setFieldError(inpEmail, $('#err-contact-email'), errEmail);
    setFieldError(inpPhone, $('#err-contact-phone'), errPhone);
    setFieldError(inpMsg,   $('#err-contact-message'), errMsg);

    if (errName || errEmail || errPhone || errMsg) {
        if (errSummary) {
            errSummary.textContent = 'Vui lòng điền đầy đủ và chính xác các thông tin có viền đỏ.';
            errSummary.style.display = 'block';
        }
        return;
    }
    if (errSummary) errSummary.style.display = 'none';

    // 2. Sanitize Payload
    const payload = {
        name: cleanClientInput(inpName.value),
        email: cleanClientInput(inpEmail.value).toLowerCase(),
        phone: phoneVal ? phoneVal.replace(/[\s.-]/g, '') : '',
        subject: cleanClientInput(subject || 'Yêu cầu tư vấn'),
        message: msgVal
    };

    const submitBtn = $('#btn-submit-contact');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang gửi tin nhắn...';
    }

    try {
        // 3. Gửi lên Back-end API
        const res = await fetch(`${API}/contacts`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(state.token ? { 'Authorization': `Bearer ${state.token}` } : {})
            },
            body: JSON.stringify(payload)
        });

        const data = await res.json();

        // 4. Xử lý phản hồi lỗi từ Server (HTTP Status 400)
        if (!res.ok || !data.success) {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Gửi yêu cầu hỗ trợ ngay';
            }
            if (data.errors) {
                if (data.errors.name)    setFieldError(inpName,  $('#err-contact-name'),    data.errors.name);
                if (data.errors.email)   setFieldError(inpEmail, $('#err-contact-email'),   data.errors.email);
                if (data.errors.phone)   setFieldError(inpPhone, $('#err-contact-phone'),   data.errors.phone);
                if (data.errors.message) setFieldError(inpMsg,   $('#err-contact-message'), data.errors.message);
            }
            if (errSummary) {
                errSummary.textContent = data.message || 'Dữ liệu không hợp lệ.';
                errSummary.style.display = 'block';
            }
            return;
        }

        // 5. Lưu thành công (HTTP Status 201)
        const modal = $('#modal');
        const c = data.data;

        modal.innerHTML = `
            <div style="text-align:center;padding:24px 10px">
                <div style="font-size:50px;margin-bottom:12px">💌</div>
                <h2 style="font-size:22px;font-weight:800;color:var(--black);margin-bottom:8px">Đã gửi yêu cầu hỗ trợ thành công!</h2>
                <div style="display:inline-block;background:#ecfdf5;color:#047857;font-weight:700;padding:6px 16px;border-radius:100px;font-size:13px;margin-bottom:16px;border:1px solid #a7f3d0">
                    Mã ticket: <strong>#${c.ticket_code || ('CSKH-' + c.id)}</strong>
                </div>
                <p style="font-size:14px;color:var(--gray-600);line-height:1.6;margin-bottom:20px">
                    Cảm ơn <strong>${c.name}</strong>! Yêu cầu hỗ trợ về <em>"${c.subject}"</em> đã được chuyển đến bộ phận CSKH của PhiShop. Chúng tôi sẽ phản hồi qua email <strong>${c.email}</strong> trong thời gian sớm nhất.
                </p>
                <button class="btn-form-submit" style="background:var(--black);width:auto;padding:12px 32px;margin:0 auto" onclick="closeModal()">
                    Đóng cửa sổ
                </button>
            </div>
        `;
        showToast('Yêu cầu hỗ trợ đã được lưu vào hệ thống!', 'success');
    } catch (e) {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Gửi yêu cầu hỗ trợ ngay';
        }
        showToast('Không thể kết nối đến máy chủ, vui lòng thử lại sau.', 'error');
    }
}

// ============================================================
//  MODAL – Login / Register
// ============================================================
function openModal(type) {
    const overlay = $('#modal-overlay');
    overlay.classList.add('open');
    showModalForm(type);
}
function closeModal() {
    $('#modal-overlay')?.classList.remove('open');
    $('#modal')?.classList.remove('modal-product-active');
}

function showModalForm(type) {
    const modal = $('#modal');
    if (type === 'login') {
        modal.innerHTML = `
            <h2>Đăng nhập</h2>
            <p class="modal-sub">Chào mừng bạn quay trở lại</p>
            <div class="form-error" id="auth-error"></div>
            <div class="form-group">
                <label>Email</label>
                <input type="email" id="inp-email" placeholder="you@example.com" autocomplete="email">
            </div>
            <div class="form-group">
                <label>Mật khẩu</label>
                <input type="password" id="inp-pass" placeholder="••••••••" autocomplete="current-password">
            </div>
            <button class="btn-form-submit" onclick="submitLogin()">Đăng nhập</button>
            <div class="modal-switch">Chưa có tài khoản? <a href="#" onclick="showModalForm('register')">Đăng ký ngay</a></div>
        `;
    } else {
        modal.innerHTML = `
            <h2>Tạo tài khoản</h2>
            <p class="modal-sub">Tạo tài khoản để nhận ưu đãi mua sắm</p>
            <div class="form-error" id="auth-error"></div>
            <div class="form-group">
                <label>Họ và tên</label>
                <input type="text" id="inp-name" placeholder="Nguyễn Văn A">
            </div>
            <div class="form-group">
                <label>Email</label>
                <input type="email" id="inp-email" placeholder="you@example.com" autocomplete="email">
            </div>
            <div class="form-group">
                <label>Mật khẩu</label>
                <input type="password" id="inp-pass" placeholder="Ít nhất 6 ký tự" autocomplete="new-password">
            </div>
            <button class="btn-form-submit" onclick="submitRegister()">Đăng ký</button>
            <div class="modal-switch">Đã có tài khoản? <a href="#" onclick="showModalForm('login')">Đăng nhập</a></div>
        `;
    }
}

function showAuthError(msg) {
    const el = $('#auth-error');
    if (el) { el.textContent = msg; el.classList.add('show'); }
}

async function submitLogin() {
    const email = $('#inp-email')?.value.trim();
    const pass  = $('#inp-pass')?.value;
    if (!email || !pass) { showAuthError('Vui lòng nhập email và mật khẩu.'); return; }

    const btn = $('.btn-form-submit');
    btn.textContent = 'Đang đăng nhập...'; btn.disabled = true;

    const data = await doLogin(email, pass);
    if (data.success) {
        state.user  = data.data.user;
        state.token = data.data.token;
        localStorage.setItem('phi_user',  JSON.stringify(state.user));
        localStorage.setItem('phi_token', state.token);
        updateNavAuth();
        closeModal();
        showToast(`Đăng nhập thành công, xin chào ${state.user.full_name}!`, 'success');
    } else {
        btn.textContent = 'Đăng nhập'; btn.disabled = false;
        showAuthError(data.message || 'Đăng nhập thất bại.');
    }
}

async function submitRegister() {
    const name  = $('#inp-name')?.value.trim();
    const email = $('#inp-email')?.value.trim();
    const pass  = $('#inp-pass')?.value;
    if (!name || !email || !pass) { showAuthError('Vui lòng điền đầy đủ thông tin.'); return; }
    if (pass.length < 6)          { showAuthError('Mật khẩu phải có ít nhất 6 ký tự.'); return; }

    const btn = $('.btn-form-submit');
    btn.textContent = 'Đang đăng ký...'; btn.disabled = true;

    const data = await doRegister(email, pass, name);
    if (data.success) {
        showToast('Đăng ký thành công! Vui lòng đăng nhập.', 'success');
        showModalForm('login');
    } else {
        btn.textContent = 'Đăng ký'; btn.disabled = false;
        showAuthError(data.message || 'Đăng ký thất bại.');
    }
}

// ============================================================
//  USER DROPDOWN MENU
// ============================================================
function toggleUserMenu() { $('#user-dropdown').classList.toggle('open'); }
function closeUserMenu()  { $('#user-dropdown')?.classList.remove('open'); }

// ============================================================
//  CART & CHECKOUT WORKFLOW (LUỒNG ĐẶT HÀNG COD CHUẨN NGHIỆP VỤ)
// ============================================================

// BƯỚC 1: XEM & QUẢN LÝ GIỎ HÀNG
function renderCart() {
    const listEl = $('#cart-list');
    const itemsCountEl = $('#summary-items');
    const subtotalEl = $('#summary-subtotal');
    const totalEl = $('#summary-total');
    if (!listEl) return;

    if (state.cart.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state" style="padding:48px 20px;text-align:center">
                <div style="font-size:52px;margin-bottom:12px">🛒</div>
                <h3 style="font-size:18px;font-weight:800;color:var(--black);margin-bottom:6px">Giỏ hàng của bạn đang trống</h3>
                <p style="font-size:13.5px;color:var(--gray-600);margin-bottom:20px">Hãy khám phá các dòng điện thoại mới nhất và thêm vào giỏ hàng ngay.</p>
                <button class="btn-hero-primary" style="margin:0 auto;display:inline-flex" onclick="navigateTo('products')">
                    Khám phá điện thoại ngay
                </button>
            </div>
        `;
        if (itemsCountEl) itemsCountEl.textContent = '0 sản phẩm';
        if (subtotalEl) subtotalEl.textContent = '0đ';
        if (totalEl) totalEl.textContent = '0đ';
        return;
    }

    let subtotal = 0;
    let totalQty = 0;

    const hasLockedItem = state.cart.some(i => i.product?.stock_quantity === 1 || i.is_locked_by_me);

    const bannerHtml = hasLockedItem ? `
        <div class="cart-lock-banner">
            <div class="cart-lock-banner-icon">🔒</div>
            <div class="cart-lock-banner-content">
                <div class="cart-lock-banner-title">Đang tạm khóa giữ chỗ chiếc máy độc nhất / cuối cùng cho bạn</div>
                <div class="cart-lock-banner-desc">Hệ thống đã khóa sản phẩm này trong kho để người khác không mua được. Vui lòng hoàn tất thanh toán trước khi thời gian giữ kết thúc! Nếu bạn xóa khỏi giỏ hoặc không thanh toán, sản phẩm sẽ tự động mở lại cho người sau đặt.</div>
            </div>
        </div>
    ` : '';

    listEl.innerHTML = bannerHtml + state.cart.map((item, idx) => {
        const itemTotal = item.qty * Number(item.product.price);
        subtotal += itemTotal;
        totalQty += item.qty;
        const isOneLeft = item.product.stock_quantity === 1;

        return `
            <div class="cart-item-row" data-id="${item.product.id}">
                <img src="${item.product.image_url || getBrandFallback(item.product.brand)}"
                     alt="${item.product.name}" class="cart-item-img" referrerpolicy="no-referrer"
                     onerror="this.onerror=null;this.src=getBrandFallback('${item.product.brand}')">

                <div class="cart-item-details">
                    <span class="cart-item-brand">${item.product.brand}</span>
                    <h4 class="cart-item-title">
                        ${item.product.name}
                        ${isOneLeft ? '<span class="cart-locked-tag">🔒 Giữ chỗ máy cuối</span>' : ''}
                    </h4>
                    ${item.color || item.storage ? `
                    <div class="cart-variant-badge">
                        <span>Màu: <strong>${item.color || 'Tiêu chuẩn'}</strong></span>
                        <span>•</span>
                        <span>Dung lượng: <strong>${item.storage || 'Tiêu chuẩn'}</strong></span>
                    </div>` : ''}
                    <div class="cart-item-price">${fmt(item.product.price)}</div>
                </div>

                <div class="cart-item-qty-control">
                    <button class="cart-qty-btn" onclick="changeCartQty(${idx}, -1)">−</button>
                    <span class="cart-qty-val">${item.qty}</span>
                    <button class="cart-qty-btn" onclick="changeCartQty(${idx}, 1)">+</button>
                </div>

                <div class="cart-item-total">
                    ${fmt(itemTotal)}
                </div>

                <button class="cart-remove-btn" title="Xóa khỏi giỏ và mở khóa cho người khác" onclick="removeFromCart(${idx})">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
            </div>
        `;
    }).join('');

    let discount = 0;
    if (state.appliedVoucher && state.appliedVoucher.discount) {
        discount = Math.min(state.appliedVoucher.discount, subtotal);
    }
    const finalTotal = Math.max(0, subtotal - discount);

    if (itemsCountEl) itemsCountEl.textContent = `${totalQty} sản phẩm`;
    if (subtotalEl) subtotalEl.textContent = fmt(subtotal);

    const discountRow = $('#summary-discount-row');
    const discountVal = $('#summary-discount');
    const voucherActiveBox = $('#cart-voucher-active');
    const voucherTag = $('#cart-voucher-tag');
    const voucherInput = $('#cart-voucher-input');

    if (state.appliedVoucher && discount > 0) {
        if (discountRow) discountRow.style.display = 'flex';
        if (discountVal) discountVal.textContent = `-${fmt(discount)}`;
        if (voucherActiveBox) voucherActiveBox.style.display = 'block';
        if (voucherTag) voucherTag.innerHTML = `✓ Đã áp mã <strong>${state.appliedVoucher.code}</strong> (-${fmt(discount)})`;
        if (voucherInput && !voucherInput.value) voucherInput.value = state.appliedVoucher.code;
    } else {
        if (discountRow) discountRow.style.display = 'none';
        if (voucherActiveBox) voucherActiveBox.style.display = 'none';
    }

    if (totalEl) totalEl.textContent = fmt(finalTotal);
}

// ============================================================
//  VOUCHER & MÃ GIẢM GIÁ (LUỒNG 1)
// ============================================================
async function applyVoucherAction(rawCode) {
    const code = (rawCode || '').trim().toUpperCase();
    if (!code) {
        showToast('Vui lòng nhập mã giảm giá.', 'error');
        return;
    }

    let subtotal = 0;
    state.cart.forEach(item => {
        subtotal += item.qty * Number(item.product.price);
    });

    if (subtotal <= 0) {
        showToast('Giỏ hàng trống!', 'error');
        return;
    }

    try {
        const res = await fetch(`${API}/vouchers/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, order_amount: subtotal })
        });
        const data = await res.json();
        if (data.success && data.data) {
            state.appliedVoucher = {
                code: data.data.code,
                title: data.data.title,
                discount: data.data.discount,
                final_amount: data.data.final_amount
            };
            showToast(`✓ Áp dụng mã "${data.data.code}" thành công: Giảm ${fmt(data.data.discount)}!`, 'success');
            renderCart();
            renderCheckout();
        } else {
            showToast(data.message || 'Mã giảm giá không hợp lệ.', 'error');
        }
    } catch (err) {
        showToast('Lỗi khi kiểm tra mã giảm giá.', 'error');
    }
}

function quickApplyVoucher(code) {
    const cartInp = document.getElementById('cart-voucher-input');
    const chkInp = document.getElementById('checkout-voucher-input');
    if (cartInp) cartInp.value = code;
    if (chkInp) chkInp.value = code;
    applyVoucherAction(code);
}

function applyCartVoucher() {
    const val = document.getElementById('cart-voucher-input')?.value;
    applyVoucherAction(val);
}

function applyCheckoutVoucher() {
    const val = document.getElementById('checkout-voucher-input')?.value;
    applyVoucherAction(val);
}

function removeAppliedVoucher() {
    state.appliedVoucher = null;
    showToast('Đã gỡ bỏ mã giảm giá.', 'info');
    renderCart();
    renderCheckout();
}

function changeCartQty(idx, delta) {
    const item = state.cart[idx];
    if (!item) return;

    const newQty = item.qty + delta;
    if (newQty <= 0) {
        removeFromCart(idx);
        return;
    }
    if (newQty > item.product.stock_quantity) {
        showToast(`Kho chỉ còn ${item.product.stock_quantity} máy!`, 'error');
        return;
    }

    item.qty = newQty;
    saveCart();
    updateCartBadge();
    renderCart();
}

async function removeFromCart(idx) {
    const item = state.cart[idx];
    if (!item) return;

    // Nếu sản phẩm này đang được tạm khóa (khi còn 1 máy), gọi API mở khóa ngay lập tức
    if (item.product && item.product.stock_quantity === 1 && state.token) {
        try {
            await fetch(`${API}/products/${item.product.id}/unlock-cart`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${state.token}`
                }
            });
        } catch (err) {
            console.error('Lỗi khi mở khóa sản phẩm:', err);
        }
    }

    state.cart.splice(idx, 1);
    saveCart();
    updateCartBadge();
    renderCart();
    showToast(`Đã xóa "${item.product.name}" khỏi giỏ hàng. Sản phẩm đã mở khóa lại để người sau đặt mua!`, 'info');
    reloadAllProductsData();
}

// BƯỚC 2: CHUYỂN SANG TRANG CHECKOUT BẮT BUỘC
function goToCheckout(preferredPayment = 'cod') {
    if (state.cart.length === 0) {
        showToast('Giỏ hàng của bạn đang trống!', 'error');
        return;
    }
    if (!state.user) {
        showToast('Vui lòng đăng nhập tài khoản trước khi thanh toán.', 'error');
        openModal('login');
        return;
    }
    navigateTo('checkout');
    if (preferredPayment) {
        setTimeout(() => {
            selectPaymentMethod(preferredPayment);
        }, 60);
    }
}

let selectedPayment = 'cod';
let checkoutInstState = {
    method: 'finance', // 'finance'
    packageType: 'zero', // 'zero' | 'standard'
    term: 6, // 3, 6, 9, 12, 18, 24
    downpayPct: 20, // 0, 20, 30, 40, 50, 60
    currentContract: null
};

function selectPaymentMethod(method) {
    selectedPayment = method;
    const cardCod = $('#opt-payment-cod');
    const cardSepay = $('#opt-payment-sepay') || $('#opt-payment-bank');
    const cardInst = $('#opt-payment-installment');
    const radCod = $('#rad-pay-cod');
    const radSepay = $('#rad-pay-sepay') || $('#rad-pay-bank');
    const radInst = $('#rad-pay-installment');
    const instPanel = $('#checkout-installment-panel');
    const btnConfirmText = $('#btn-confirm-text');

    cardCod?.classList.remove('selected');
    cardSepay?.classList.remove('selected');
    cardInst?.classList.remove('selected');

    if (method === 'cod') {
        cardCod?.classList.add('selected');
        if (radCod) radCod.checked = true;
        if (instPanel) instPanel.style.display = 'none';
        if (btnConfirmText) btnConfirmText.textContent = 'Xác nhận Đặt hàng (COD)';
    } else if (method === 'sepay' || method === 'bank') {
        cardSepay?.classList.add('selected');
        if (radSepay) radSepay.checked = true;
        if (instPanel) instPanel.style.display = 'none';
        if (btnConfirmText) btnConfirmText.textContent = 'Tiến hành Thanh toán qua mã QR (SePay) →';
    } else if (method === 'installment') {
        cardInst?.classList.add('selected');
        if (radInst) radInst.checked = true;
        if (instPanel) instPanel.style.display = 'block';
        if (btnConfirmText) btnConfirmText.textContent = 'Xác nhận & Tự động tạo Hợp đồng Trả góp ✍️';
        updateCheckoutInstCalc();
    }
}

function setCheckoutInstMethod(m) {
    checkoutInstState.method = 'finance';
    const tabFin = $('#chk-tab-finance');
    const optFin = $('#optgroup-finance');
    const providerSelect = $('#chk-inst-provider');
    const pkgBlock = $('#chk-package-block');

    tabFin?.classList.add('active');
    if (optFin) optFin.style.display = '';
    if (providerSelect && !providerSelect.value) providerSelect.value = 'Công ty Tài chính Home Credit Việt Nam';
    if (pkgBlock) pkgBlock.style.display = 'block';
    updateCheckoutInstCalc();
}

function setCheckoutInstPackage(pkg) {
    checkoutInstState.packageType = pkg;
    $('#chk-pkg-zero')?.classList.toggle('active', pkg === 'zero');
    $('#chk-pkg-std')?.classList.toggle('active', pkg === 'standard');
    updateCheckoutInstCalc();
}

function setCheckoutInstTerm(term) {
    checkoutInstState.term = parseInt(term, 10) || 6;
    $$('.chk-term-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.term, 10) === checkoutInstState.term);
    });
    const termDisplay = $('#chk-display-term');
    if (termDisplay) termDisplay.textContent = `${checkoutInstState.term} tháng`;
    updateCheckoutInstCalc();
}

function setCheckoutInstDownpay(pct) {
    checkoutInstState.downpayPct = parseFloat(pct) || 0;
    $$('.chk-downpay-btn').forEach(btn => {
        btn.classList.toggle('active', parseFloat(btn.dataset.down) === checkoutInstState.downpayPct);
    });
    const downDisplay = $('#chk-display-downpay');
    if (downDisplay) downDisplay.textContent = `${checkoutInstState.downpayPct}%`;
    updateCheckoutInstCalc();
}

function updateCheckoutInstCalc() {
    let subtotal = 0;
    state.cart.forEach(i => {
        subtotal += i.qty * Number(i.product.price);
    });

    let discount = 0;
    if (state.appliedVoucher && state.appliedVoucher.discount) {
        discount = Math.min(state.appliedVoucher.discount, subtotal);
    }
    const orderTotal = Math.max(0, subtotal - discount);

    const downpayAmount = Math.round(orderTotal * (checkoutInstState.downpayPct / 100));
    const pGoc = Math.max(0, orderTotal - downpayAmount);

    let rate = 0;
    if (checkoutInstState.packageType === 'zero') {
        rate = 0;
    } else {
        rate = 0.0149;
    }

    const totalInterest = Math.round(pGoc * rate * checkoutInstState.term);
    const totalPay = pGoc + totalInterest;
    const monthlyPayment = checkoutInstState.term > 0 ? Math.round(totalPay / checkoutInstState.term) : 0;

    // DOM Updates
    const elMonthly = $('#chk-fin-monthly');
    if (elMonthly) elMonthly.textContent = `${fmt(monthlyPayment)} / tháng`;

    const elTotalOrder = $('#chk-fin-total-order');
    if (elTotalOrder) elTotalOrder.textContent = fmt(orderTotal);

    const elDownPct = $('#chk-fin-down-pct');
    if (elDownPct) elDownPct.textContent = `${checkoutInstState.downpayPct}%`;

    const elDownAmount = $('#chk-fin-down-amount');
    if (elDownAmount) elDownAmount.textContent = fmt(downpayAmount);

    const elPrincipal = $('#chk-fin-principal');
    if (elPrincipal) elPrincipal.textContent = fmt(pGoc);

    const elRateVal = $('#chk-fin-rate-val');
    if (elRateVal) elRateVal.textContent = rate === 0 ? '0% / tháng (Miễn phí lãi)' : '1.49% / tháng (Lãi phẳng)';

    const elInterest = $('#chk-fin-interest');
    if (elInterest) elInterest.textContent = fmt(totalInterest);

    const elTotalPay = $('#chk-fin-total-pay');
    if (elTotalPay) elTotalPay.textContent = fmt(totalPay);

    const elRateTag = $('#chk-fin-rate-tag');
    if (elRateTag) {
        elRateTag.textContent = rate === 0 ? '⭐ Ưu đãi 0% Lãi suất • Phí hồ sơ 0đ' : 'Lãi suất 1.49%/tháng • Tỷ lệ duyệt 99%';
    }

    const elScheduleSub = $('#chk-fin-schedule-sub');
    if (elScheduleSub) {
        const provider = $('#chk-inst-provider')?.value || 'Đơn vị tài chính';
        elScheduleSub.textContent = `Góp ${checkoutInstState.term} tháng qua ${provider} • Kỳ nộp: Ngày 05 hàng tháng`;
    }
}

function renderCheckout() {
    const itemsListEl = $('#checkout-items-list');
    const countEl = $('#checkout-item-count');
    const subtotalEl = $('#checkout-subtotal');
    const totalEl = $('#checkout-total');

    let subtotal = 0;
    let totalQty = 0;

    if (itemsListEl) {
        itemsListEl.innerHTML = state.cart.map(item => {
            const itemTotal = item.qty * Number(item.product.price);
            subtotal += itemTotal;
            totalQty += item.qty;

            return `
                <div class="checkout-item-mini">
                    <img src="${item.product.image_url || getBrandFallback(item.product.brand)}"
                         alt="${item.product.name}" referrerpolicy="no-referrer"
                         onerror="this.onerror=null;this.src=getBrandFallback('${item.product.brand}')">
                    <div class="checkout-item-mini-info">
                        <div class="checkout-item-mini-name">${item.product.name}</div>
                        <div class="checkout-item-mini-qty">Số lượng: ${item.qty} × ${fmt(item.product.price)}</div>
                    </div>
                    <div class="checkout-item-mini-price">${fmt(itemTotal)}</div>
                </div>
            `;
        }).join('');
    }

    let discount = 0;
    if (state.appliedVoucher && state.appliedVoucher.discount) {
        discount = Math.min(state.appliedVoucher.discount, subtotal);
    }
    const finalTotal = Math.max(0, subtotal - discount);

    if (countEl) countEl.textContent = `${totalQty} món`;
    if (subtotalEl) subtotalEl.textContent = fmt(subtotal);

    const discountRow = $('#checkout-discount-row');
    const discountVal = $('#checkout-discount');
    const voucherActiveBox = $('#checkout-voucher-active');
    const voucherTag = $('#checkout-voucher-tag');
    const voucherInput = $('#checkout-voucher-input');

    if (state.appliedVoucher && discount > 0) {
        if (discountRow) discountRow.style.display = 'flex';
        if (discountVal) discountVal.textContent = `-${fmt(discount)}`;
        if (voucherActiveBox) voucherActiveBox.style.display = 'block';
        if (voucherTag) voucherTag.innerHTML = `✓ Đã áp mã <strong>${state.appliedVoucher.code}</strong> (-${fmt(discount)})`;
        if (voucherInput && !voucherInput.value) voucherInput.value = state.appliedVoucher.code;
    } else {
        if (discountRow) discountRow.style.display = 'none';
        if (voucherActiveBox) voucherActiveBox.style.display = 'none';
    }

    if (totalEl) totalEl.textContent = fmt(finalTotal);

    // Cập nhật bảng tính toán trả góp realtime
    updateCheckoutInstCalc();

    // Điền tự động thông tin từ User Profile nếu có
    const inpName = $('#checkout-inp-name');
    const inpEmail = $('#checkout-inp-email');
    const inpPhone = $('#checkout-inp-phone');
    const inpAddress = $('#checkout-inp-address');

    if (state.user) {
        if (inpName && !inpName.value) inpName.value = state.user.full_name || '';
        if (inpEmail && !inpEmail.value) inpEmail.value = state.user.email || '';
        if (inpPhone && !inpPhone.value && state.user.phone) inpPhone.value = state.user.phone;
        if (inpAddress && !inpAddress.value && state.user.address) inpAddress.value = state.user.address;
    }

    // Gắn sự kiện validate realtime
    inpName?.addEventListener('input', () => {
        setFieldError(inpName, $('#err-checkout-name'), validateFullName(inpName.value));
    });
    inpPhone?.addEventListener('input', () => {
        setFieldError(inpPhone, $('#err-checkout-phone'), validateVNPhone(inpPhone.value));
    });
    inpAddress?.addEventListener('input', () => {
        const val = inpAddress.value.trim();
        const err = !val ? 'Vui lòng nhập địa chỉ nhận hàng.' : (val.length < 10 ? 'Địa chỉ tối thiểu 10 ký tự (gồm số nhà, tên đường, quận/huyện).' : '');
        setFieldError(inpAddress, $('#err-checkout-address'), err);
    });

    const inpIdCard = $('#chk-inp-idcard');
    inpIdCard?.addEventListener('input', () => {
        setFieldError(inpIdCard, $('#err-chk-idcard'), validateIdCard(inpIdCard.value));
    });
}

// BƯỚC 3: BẤM "XÁC NHẬN ĐẶT HÀNG / KÝ HỢP ĐỒNG TRẢ GÓP"
async function submitCheckoutOrder() {
    if (!state.user) {
        showToast('Vui lòng đăng nhập trước khi đặt hàng.', 'error');
        openModal('login');
        return;
    }
    if (state.cart.length === 0) {
        showToast('Giỏ hàng trống!', 'error');
        return;
    }

    const inpName = $('#checkout-inp-name');
    const inpPhone = $('#checkout-inp-phone');
    const inpEmail = $('#checkout-inp-email');
    const inpAddress = $('#checkout-inp-address');
    const inpNote = $('#checkout-inp-note');
    const errSummary = $('#checkout-form-error');

    // 1. Lớp Front-end Validate
    const errName = validateFullName(inpName?.value);
    const errPhone = validateVNPhone(inpPhone?.value);
    const addrVal = cleanClientInput(inpAddress?.value);
    const errAddress = !addrVal ? 'Vui lòng nhập địa chỉ nhận hàng.' : (addrVal.length < 10 ? 'Địa chỉ quá ngắn (tối thiểu 10 ký tự, gồm số nhà, tên đường).' : '');

    setFieldError(inpName, $('#err-checkout-name'), errName);
    setFieldError(inpPhone, $('#err-checkout-phone'), errPhone);
    setFieldError(inpAddress, $('#err-checkout-address'), errAddress);

    let hasError = (errName || errPhone || errAddress);

    // Validate phụ cho Trả góp
    let installmentPayload = null;
    if (selectedPayment === 'installment') {
        const inpId = $('#chk-inp-idcard');
        const inpBirth = $('#chk-inp-birthdate');
        const inpDate = $('#chk-inp-iddate');
        const inpPlace = $('#chk-inp-idplace');
        const inpIncome = $('#chk-inp-income');
        const inpAgree = $('#chk-inp-agree');
        const providerVal = $('#chk-inst-provider')?.value || 'Công ty Tài chính Home Credit Việt Nam';

        const errId = validateIdCard(inpId?.value);
        const errBirth = !inpBirth?.value ? 'Vui lòng chọn ngày sinh.' : '';
        const errAgree = !inpAgree?.checked ? 'Vui lòng đồng ý cam kết điều khoản Hợp đồng trả góp.' : '';

        setFieldError(inpId, $('#err-chk-idcard'), errId);
        setFieldError(inpBirth, $('#err-chk-birthdate'), errBirth);
        setFieldError(inpAgree, $('#err-chk-agree'), errAgree);

        if (errId || errBirth || errAgree) {
            hasError = true;
        }

        installmentPayload = {
            method: checkoutInstState.method,
            provider: providerVal,
            term_months: checkoutInstState.term,
            prepaid_percent: checkoutInstState.downpayPct,
            package_type: checkoutInstState.packageType,
            id_card: cleanClientInput(inpId?.value || ''),
            id_card_date: cleanClientInput(inpDate?.value || '15/08/2022'),
            id_card_place: cleanClientInput(inpPlace?.value || 'Cục Cảnh sát QLHC về TTXH'),
            birth_date: inpBirth?.value || '1998-05-20',
            monthly_income: inpIncome?.value || '15,000,000 đ',
            email: cleanClientInput(inpEmail?.value || state.user?.email || '')
        };
    }

    if (hasError) {
        if (errSummary) {
            errSummary.textContent = 'Vui lòng kiểm tra và điền đầy đủ các trường thông tin hợp lệ có viền đỏ.';
            errSummary.style.display = 'block';
        }
        return;
    }
    if (errSummary) errSummary.style.display = 'none';

    // 2. Chuẩn hóa Payload
    const payload = {
        customer_name: cleanClientInput(inpName.value),
        phone: cleanClientInput(inpPhone.value).replace(/[\s.-]/g, ''),
        shipping_address: addrVal,
        payment_method: selectedPayment || 'cod',
        note: cleanClientInput(inpNote?.value || ''),
        voucher_code: state.appliedVoucher ? state.appliedVoucher.code : '',
        items: state.cart.map(i => ({
            product_id: parseInt(i.product.id, 10),
            quantity: parseInt(i.qty, 10),
            color: i.color || '',
            storage: i.storage || ''
        })),
        installment: installmentPayload
    };

    const confirmBtn = $('#btn-confirm-order');
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `<span>⏳ Đang xử lý & khởi tạo Hợp đồng...</span>`;
    }

    try {
        // 3. Gửi lên Back-end API (Kiểm duyệt lớp 2, Transaction trừ kho & Lập hợp đồng)
        const res = await fetch(`${API}/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify(payload)
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg> <span id="btn-confirm-text">${selectedPayment === 'installment' ? 'Xác nhận & Tự động tạo Hợp đồng Trả góp ✍️' : (selectedPayment === 'sepay' ? 'Tiến hành Thanh toán qua mã QR (SePay) →' : 'Xác nhận Đặt hàng (COD)')}</span>`;
            }
            if (data.errors) {
                if (data.errors.customer_name) setFieldError(inpName, $('#err-checkout-name'), data.errors.customer_name);
                if (data.errors.phone) setFieldError(inpPhone, $('#err-checkout-phone'), data.errors.phone);
                if (data.errors.shipping_address) setFieldError(inpAddress, $('#err-checkout-address'), data.errors.shipping_address);
                if (data.errors.id_card) setFieldError($('#chk-inp-idcard'), $('#err-chk-idcard'), data.errors.id_card);
            }
            if (errSummary) {
                errSummary.textContent = data.message || 'Không thể tạo đơn hàng. Vui lòng thử lại.';
                errSummary.style.display = 'block';
            }
            return;
        }

        // 4. Đặt hàng thành công: Clear giỏ hàng trong LocalStorage & UI, reset Voucher
        const newOrder = data.data;
        state.cart = [];
        state.appliedVoucher = null;
        saveCart();
        updateCartBadge();

        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg> <span id="btn-confirm-text">Xác nhận Đặt hàng (COD)</span>`;
        }

        // 5. NẾU LỰA CHỌN THANH TOÁN TRẢ GÓP:
        if (selectedPayment === 'installment') {
            const contractObj = newOrder.contract || newOrder.contract_data || null;
            if (contractObj) {
                checkoutInstState.currentContract = contractObj;
            }

            const titleEl = $('#order-success-title');
            const descEl = $('#success-order-desc');
            const statusEl = $('#success-order-status');
            const codeEl = $('#success-order-code');
            const custNameEl = $('#success-customer-name');
            const phoneEl = $('#success-phone');
            const addrEl = $('#success-address');
            const methodEl = $('#success-pay-method');
            const totalEl = $('#success-total');
            const contractBox = $('#success-contract-action-box');

            if (titleEl) titleEl.textContent = '🎉 Đăng ký mua trả góp thành công!';
            if (codeEl) codeEl.textContent = `Mã đơn hàng: #DH-${newOrder.id}`;
            if (statusEl) {
                statusEl.innerHTML = `<span style="background:#fef3c7;color:#b45309;padding:5px 14px;border-radius:100px;font-size:12.5px;font-weight:700">⏳ Đang đợi Admin duyệt hồ sơ</span>`;
            }
            if (descEl) {
                descEl.innerHTML = `Chúc mừng bạn! Hồ sơ đăng ký mua trả góp cho đơn hàng <strong>#DH-${newOrder.id}</strong> đã được nộp thành công trên hệ thống. <strong>Hiện tại hồ sơ đang ở trạng thái: ĐỢI ADMIN DUYỆT</strong>. Bạn có thể bấm nút bên dưới để xem/in Hợp đồng trả góp điện tử đã ký số.`;
            }
            if (custNameEl) custNameEl.textContent = newOrder.customer_name || payload.customer_name;
            if (phoneEl) phoneEl.textContent = newOrder.phone || payload.phone;
            if (addrEl) addrEl.textContent = newOrder.shipping_address;
            if (methodEl) {
                const termStr = payload.installment?.term_months || 6;
                const provStr = payload.installment?.provider || (payload.installment?.method === 'credit_card' ? 'Thẻ tín dụng' : 'Công ty tài chính');
                methodEl.textContent = `Mua Trả Góp (${termStr} tháng - ${provStr})`;
            }
            if (totalEl) totalEl.textContent = fmt(newOrder.total_amount);
            if (contractBox) contractBox.style.display = 'block';

            navigateTo('order-success');
            refreshNotificationsBadge();
            showToast('🎉 Đăng ký mua trả góp thành công! Đang đợi Admin duyệt hồ sơ.', 'success');
            return;
        }

        // 6. NẾU LỰA CHỌN THANH TOÁN QR SEPAY:
        if (selectedPayment === 'sepay' || selectedPayment === 'bank') {
            showToast('Đơn hàng đã được tạo thành công! Vui lòng quét mã QR để chuyển khoản.', 'info');
            openSepayPaymentPage(newOrder);
            return;
        }

        // 7. NẾU LỰA CHỌN THANH TOÁN COD:
        const titleEl = $('#order-success-title');
        const descEl = $('#success-order-desc');
        const statusEl = $('#success-order-status');
        const codeEl = $('#success-order-code');
        const custNameEl = $('#success-customer-name');
        const phoneEl = $('#success-phone');
        const addrEl = $('#success-address');
        const methodEl = $('#success-pay-method');
        const totalEl = $('#success-total');
        const contractBox = $('#success-contract-action-box');

        if (titleEl) titleEl.textContent = 'Đặt hàng thành công!';
        if (codeEl) codeEl.textContent = `Mã đơn hàng: #DH-${newOrder.id}`;
        if (statusEl) {
            statusEl.innerHTML = `<span style="background:#fef3c7;color:#b45309;padding:5px 14px;border-radius:100px;font-size:12.5px;font-weight:700">⏳ Chờ xác nhận (Đợi Admin duyệt)</span>`;
        }
        if (descEl) {
            descEl.innerHTML = `Cảm ơn bạn đã tin tưởng mua sắm tại <strong>PhiShop</strong>. Đơn hàng của bạn đã được ghi nhận vào hệ thống và đang chờ bộ phận quản trị xác nhận.`;
        }
        if (custNameEl) custNameEl.textContent = newOrder.customer_name || payload.customer_name;
        if (phoneEl) phoneEl.textContent = newOrder.phone || payload.phone;
        if (addrEl) addrEl.textContent = newOrder.shipping_address;
        if (methodEl) methodEl.textContent = 'Thanh toán khi nhận hàng (COD)';
        if (totalEl) totalEl.textContent = fmt(newOrder.total_amount);
        if (contractBox) contractBox.style.display = 'none';

        navigateTo('order-success');
        refreshNotificationsBadge();
        showToast('Đặt hàng COD thành công! Đơn hàng đã được lưu vào hệ thống.', 'success');

    } catch (err) {
        console.error('❌ Lỗi đặt hàng:', err);
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg> <span id="btn-confirm-text">Xác nhận Đặt hàng (COD)</span>`;
        }
        showToast('Không thể kết nối đến máy chủ, vui lòng thử lại sau.', 'error');
    }
}

// ============================================================
//  HIỂN THỊ VÀ XỬ LÝ FORM HỢP ĐỒNG TRẢ GÓP PHÁP LÝ TỰ ĐỘNG
// ============================================================
function openCurrentContractModal() {
    if (checkoutInstState.currentContract) {
        openContractModal(checkoutInstState.currentContract);
    } else {
        const codeText = $('#success-order-code')?.textContent || '';
        const m = codeText.match(/\d+/);
        if (m) {
            viewOrderContract(m[0]);
        } else {
            showToast('Đang tải bản hợp đồng...', 'info');
        }
    }
}

function openContractModal(contract) {
    if (!contract) return;
    checkoutInstState.currentContract = contract;

    const overlay = $('#contract-modal-overlay');
    const paper = $('#contract-paper');
    if (!overlay || !paper) return;

    paper.innerHTML = renderContractPaperHTML(contract);
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeContractModal() {
    const overlay = $('#contract-modal-overlay');
    if (overlay) overlay.classList.remove('open');
    document.body.style.overflow = '';
    // Chỉ điều hướng vào trang đơn hàng nếu khách vừa nộp đơn từ checkout/order-success
    if (state.currentPage === 'checkout' || state.currentPage === 'order-success') {
        navigateTo('orders');
    }
}

function printInstallmentContract() {
    window.print();
}

function copyContractNumber() {
    const num = checkoutInstState.currentContract?.contract_number;
    if (num) {
        navigator.clipboard?.writeText(num);
        showToast(`Đã sao chép mã hợp đồng: ${num}`, 'success');
    }
}

async function viewOrderContract(orderId) {
    try {
        showToast('Đang tải bản hợp đồng trả góp...', 'info');
        const res = await fetch(`${API}/installments/order/${orderId}`, {
            headers: {
                ...(state.token ? { 'Authorization': `Bearer ${state.token}` } : {})
            }
        });
        const data = await res.json();
        if (data.success && data.data && (data.data.contract_data || data.data.contract)) {
            openContractModal(data.data.contract_data || data.data.contract);
        } else {
            showToast('Không tìm thấy hợp đồng trả góp cho đơn hàng này.', 'error');
        }
    } catch (e) {
        showToast('Lỗi khi tải hợp đồng trả góp.', 'error');
    }
}

function renderContractPaperHTML(contract) {
    if (!contract) return '<div style="padding:40px;text-align:center;color:#64748b">Không có dữ liệu hợp đồng.</div>';
    const c = contract;
    c.party_a = c.party_a || {
        name: 'CÔNG TY CỔ PHẦN CÔNG NGHỆ & BÁN LẺ PHISHOP',
        tax_code: '0317892345',
        representative: 'Quách Đại Phi',
        position: 'Tổng Giám đốc Điều hành',
        address: '123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        hotline: '1900 8888',
        email: 'hotro@phishop.vn',
        bank_account: '0901234567 - MB Bank (Ngân hàng TMCP Quân Đội)'
    };
    c.party_b = c.party_b || {
        full_name: c.customer_name || 'Khách hàng PhiShop',
        id_card: c.id_card || 'Chưa cung cấp',
        phone: c.phone || '',
        address: c.address || 'Tại cửa hàng PhiShop'
    };
    c.party_c = c.party_c || {
        name: 'Công ty Tài chính TNHH MTV FE Credit / Home Credit',
        method: 'Trả góp qua Công ty Tài chính',
        package_name: 'Gói Vay Tiêu Dùng Chuẩn Linh Hoạt'
    };
    c.products = c.products || [];
    c.financial = c.financial || {
        total_amount: c.total_payment || c.product_price || 0,
        monthly_rate_percent: 0,
        prepaid_percent: c.prepaid_percent || 0,
        prepaid_amount: c.prepaid_amount || 0,
        principal_amount: (c.total_payment || c.product_price || 0) - (c.prepaid_amount || 0),
        total_interest: 0,
        monthly_payment: c.monthly_payment || 0,
        term_months: c.term_months || 6,
        total_payment: c.total_payment || c.product_price || 0,
        first_due_date: '05 tháng tiếp theo'
    };
    c.schedule = c.schedule || [];
    c.terms = c.terms || [];
    c.signatures = c.signatures || {
        party_a: { signer: 'Quách Đại Phi' },
        party_b: { signer: c.party_b.full_name || 'Khách hàng', phone: c.party_b.phone }
    };

    const now = new Date(c.created_at || Date.now());
    const dateFormatted = c.created_date_formatted || `Ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}`;

    return `
        <div class="contract-doc">
            <!-- Banner Thông Báo Trạng Thái Xét Duyệt -->
            <div style="background:#fffbeb;border:2px solid #fde68a;border-radius:10px;padding:14px 18px;margin-bottom:20px;display:flex;align-items:center;gap:14px;box-shadow:0 2px 8px rgba(245,158,11,.08)">
                <span style="font-size:26px">⏳</span>
                <div>
                    <div style="font-size:14.5px;font-weight:800;color:#92400e">TRẠNG THÁI HỒ SƠ: ĐÃ NỘP THÀNH CÔNG • ĐANG ĐỢI ADMIN DUYỆT</div>
                    <div style="font-size:12.5px;color:#b45309;margin-top:2px;line-height:1.4">
                        Hợp đồng điện tử đã được xác thực mã OTP và lưu vào hệ thống. Quản trị viên (Admin) và đối tác tài chính đang thẩm định thông tin để phê duyệt hồ sơ trong vòng 15-30 phút.
                    </div>
                </div>
            </div>

            <!-- Header Quốc gia -->
            <div class="contract-header">
                <div class="contract-national-heading">
                    <h4>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</h4>
                    <p>Độc lập – Tự do – Hạnh phúc</p>
                    <div class="contract-hr">─── ❖ ───</div>
                </div>
                <div class="contract-meta-row">
                    <div>Mã số HĐ: <strong>${c.contract_number}</strong>/HĐTG-PHISHOP</div>
                    <div>${dateFormatted}</div>
                </div>
            </div>

            <!-- Tựa đề hợp đồng -->
            <div class="contract-main-title">
                <h3>HỢP ĐỒNG MUA BÁN THIẾT BỊ VÀ TÍN DỤNG TIÊU DÙNG TRẢ GÓP</h3>
                <p class="contract-subtitle">(Văn bản xác lập dưới hình thức thông điệp dữ liệu điện tử theo Luật Giao dịch điện tử số 20/2023/QH15)</p>
            </div>

            <!-- Căn cứ pháp lý -->
            <div class="contract-legal-basis">
                <p><em>- Căn cứ Bộ luật Dân sự số 91/2015/QH13 ngày 24/11/2015 của Quốc hội nước CHXHCN Việt Nam;</em></p>
                <p><em>- Căn cứ Luật Các tổ chức tín dụng và Thông tư quy định về cho vay tiêu dùng của Ngân hàng Nhà nước;</em></p>
                <p><em>- Căn cứ Luật Bảo vệ quyền lợi người tiêu dùng và Luật Giao dịch điện tử hiện hành;</em></p>
                <p><em>- Căn cứ nhu cầu mua sắm thiết bị viễn thông chính hãng của Bên Mua và quy định bán hàng trả góp của Bên Bán.</em></p>
            </div>

            <div class="contract-section-heading">Hôm nay, các Bên thống nhất ký kết Hợp đồng mua bán trả góp với các nội dung sau:</div>

            <!-- ĐIỀU 1: CÁC BÊN THAM GIA -->
            <div class="contract-party-block">
                <h4 class="party-title">BÊN A: BÊN BÁN HÀNG & PHÂN PHỐI THIẾT BỊ (PHISHOP)</h4>
                <div class="party-info-grid">
                    <div><strong>Tên doanh nghiệp:</strong> ${c.party_a.name}</div>
                    <div><strong>Mã số thuế (MST):</strong> ${c.party_a.tax_code}</div>
                    <div><strong>Đại diện pháp luật:</strong> Ông <strong>${c.party_a.representative}</strong> – Chức vụ: ${c.party_a.position}</div>
                    <div><strong>Địa chỉ trụ sở chính:</strong> ${c.party_a.address}</div>
                    <div><strong>Hotline CSKH:</strong> ${c.party_a.hotline} • <strong>Email:</strong> ${c.party_a.email}</div>
                    <div><strong>Tài khoản thanh toán:</strong> ${c.party_a.bank_account}</div>
                </div>
            </div>

            <div class="contract-party-block">
                <h4 class="party-title">BÊN B: BÊN MUA HÀNG & ĐỨNG TÊN VAY TRẢ GÓP (KHÁCH HÀNG)</h4>
                <div class="party-info-grid">
                    <div><strong>Họ và tên:</strong> <span class="highlight-txt">${c.party_b.full_name}</span></div>
                    <div><strong>Số CCCD / CMND:</strong> <span class="highlight-txt">${c.party_b.id_card}</span></div>
                    <div><strong>Ngày cấp CCCD:</strong> ${c.party_b.id_card_date || '15/08/2022'} • <strong>Nơi cấp:</strong> ${c.party_b.id_card_place || 'Cục CS QLHC về TTXH'}</div>
                    <div><strong>Ngày tháng năm sinh:</strong> ${c.party_b.birth_date || '1998-05-20'} • <strong>Thu nhập:</strong> ${c.party_b.monthly_income || '15,000,000 đ'}</div>
                    <div><strong>Số điện thoại:</strong> <strong>${c.party_b.phone}</strong> • <strong>Email:</strong> ${c.party_b.email || 'Chưa cung cấp'}</div>
                    <div><strong>Địa chỉ giao nhận & thường trú:</strong> ${c.party_b.address}</div>
                </div>
            </div>

            <div class="contract-party-block">
                <h4 class="party-title">BÊN C: ĐƠN VỊ TÀI TRỢ TÍN DỤNG & ĐỐI TÁC TRẢ GÓP LIÊN KẾT</h4>
                <div class="party-info-grid">
                    <div><strong>Tổ chức tài chính / Ngân hàng:</strong> <strong>${c.party_c.name}</strong></div>
                    <div><strong>Phương thức trả góp:</strong> ${c.party_c.method}</div>
                    <div><strong>Chương trình ưu đãi:</strong> ${c.party_c.package_name}</div>
                </div>
            </div>

            <!-- ĐIỀU 1: DANH MỤC THIẾT BỊ -->
            <div class="contract-clause">
                <h4>ĐIỀU 1: ĐỐI TƯỢNG HỢP ĐỒNG (DANH MỤC SẢN PHẨM TRẢ GÓP)</h4>
                <p>Bên A cam kết cung cấp và Bên B đồng ý mua theo hình thức trả góp danh mục sản phẩm chính hãng sau đây:</p>
                <table class="contract-table">
                    <thead>
                        <tr>
                            <th style="width:45px;text-align:center">STT</th>
                            <th>Tên Thiết Bị / Model Điện Thoại</th>
                            <th style="width:80px;text-align:center">Số Lượng</th>
                            <th style="text-align:right">Đơn Giá Niêm Yết</th>
                            <th style="text-align:right">Thành Tiền</th>
                            <th>Thời Hạn Bảo Hành</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(c.products || []).map((p, idx) => `
                            <tr>
                                <td style="text-align:center">${idx + 1}</td>
                                <td><strong>${p.name}</strong></td>
                                <td style="text-align:center">${p.quantity} máy</td>
                                <td style="text-align:right">${fmt(p.price)}</td>
                                <td style="text-align:right"><strong>${fmt(p.total)}</strong></td>
                                <td>${p.warranty || '12 tháng chính hãng (1 đổi 1 30 ngày)'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td colspan="4" style="text-align:right;font-weight:700">TỔNG GIÁ TRỊ THIẾT BỊ MUA SẮM (ĐÃ BAO GỒM VAT):</td>
                            <td colspan="2" style="font-weight:800;color:var(--accent);font-size:15px;text-align:left">
                                ${fmt(c.financial.total_amount)}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>

            <!-- ĐIỀU 2: PHƯƠNG ÁN TÀI CHÍNH -->
            <div class="contract-clause">
                <h4>ĐIỀU 2: PHƯƠNG ÁN TÀI CHÍNH VÀ NGHĨA VỤ THANH TOÁN TRẢ GÓP</h4>
                <p>Hai bên thống nhất các chỉ tiêu tài chính chi tiết được xác lập chính xác cho giao dịch này như sau:</p>
                <table class="contract-table fin-summary-table">
                    <tbody>
                        <tr>
                            <td style="width:30%"><strong>1. Tổng giá trị thiết bị:</strong></td>
                            <td style="width:20%;text-align:right"><strong>${fmt(c.financial.total_amount)}</strong></td>
                            <td style="width:30%"><strong>5. Lãi suất vay thỏa thuận:</strong></td>
                            <td style="width:20%;text-align:right"><strong>${c.financial.monthly_rate_percent}% / tháng</strong></td>
                        </tr>
                        <tr>
                            <td><strong>2. Số tiền trả trước (${c.financial.prepaid_percent}%):</strong></td>
                            <td style="text-align:right;color:#0284c7"><strong>${fmt(c.financial.prepaid_amount)}</strong></td>
                            <td><strong>6. Tổng tiền lãi phát sinh:</strong></td>
                            <td style="text-align:right"><strong>${fmt(c.financial.total_interest)}</strong></td>
                        </tr>
                        <tr>
                            <td><strong>3. Số tiền vay tín dụng (Gốc):</strong></td>
                            <td style="text-align:right"><strong>${fmt(c.financial.principal_amount)}</strong></td>
                            <td><strong>7. Số tiền góp định kỳ hàng tháng:</strong></td>
                            <td style="text-align:right;color:#b45309;font-size:14.5px"><strong>${fmt(c.financial.monthly_payment)} / tháng</strong></td>
                        </tr>
                        <tr>
                            <td><strong>4. Kỳ hạn trả góp:</strong></td>
                            <td style="text-align:right"><strong>${c.financial.term_months} tháng</strong></td>
                            <td><strong>8. Tổng thanh toán toàn bộ hợp đồng:</strong></td>
                            <td style="text-align:right;color:var(--accent);font-size:14.5px"><strong>${fmt(c.financial.total_payment)}</strong></td>
                        </tr>
                        <tr>
                            <td colspan="4" style="background:#f8fafc;padding:10px 14px;font-size:12.5px;line-height:1.6">
                                📅 <strong>Quy định kỳ thanh toán:</strong> Bên B nộp tiền góp hàng tháng trước hoặc vào <strong>Ngày 05 hàng tháng</strong>. Kỳ thanh toán đầu tiên: <strong>${c.financial.first_due_date || '05 tháng tiếp theo'}</strong>.
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- ĐIỀU 3: LỊCH TRẢ NỢ TỪNG THÁNG -->
            <div class="contract-clause">
                <h4>ĐIỀU 3: BẢNG LỊCH TRẢ NỢ CHI TIẾT THEO TỪNG THÁNG (AMORTIZATION SCHEDULE)</h4>
                <p>Kế hoạch trả nợ chi tiết được phân bổ theo từng kỳ hạn trả góp cụ thể của hợp đồng này:</p>
                <table class="contract-table schedule-table">
                    <thead>
                        <tr>
                            <th style="text-align:center">Kỳ Số</th>
                            <th style="text-align:center">Ngày Đến Hạn</th>
                            <th style="text-align:right">Tiền Nợ Gốc (VNĐ)</th>
                            <th style="text-align:right">Tiền Lãi (VNĐ)</th>
                            <th style="text-align:right">Tổng Góp Kỳ Này (VNĐ)</th>
                            <th style="text-align:right">Dư Nợ Gốc Còn Lại</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(c.schedule || []).map(row => `
                            <tr>
                                <td style="text-align:center;font-weight:700">Kỳ ${row.period}/${c.financial.term_months}</td>
                                <td style="text-align:center">${row.due_date}</td>
                                <td style="text-align:right">${fmt(row.principal)}</td>
                                <td style="text-align:right">${fmt(row.interest)}</td>
                                <td style="text-align:right;font-weight:700;color:#047857">${fmt(row.total_amount)}</td>
                                <td style="text-align:right">${fmt(row.remaining_principal)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>

            <!-- ĐIỀU 4: CÁC ĐIỀU KHOẢN CHUNG -->
            <div class="contract-clause">
                <h4>ĐIỀU 4: QUYỀN VÀ NGHĨA VỤ CỦA CÁC BÊN</h4>
                <div class="contract-terms-list">
                    ${(c.terms || []).map(t => `
                        <div class="term-item">
                            <strong>${t.title}:</strong>
                            <span>${t.content}</span>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- ĐIỀU 5: CHỮ KÝ VÀ MỘC ĐỎ XÁC THỰC -->
            <div class="contract-clause">
                <h4>ĐIỀU 5: XÁC LẬP & CHỮ KÝ SỐ ĐIỆN TỬ CÁC BÊN</h4>
                <div class="contract-signatures-box">
                    <div class="sig-col sig-party-a">
                        <div class="sig-role">ĐẠI DIỆN BÊN BÁN (BÊN A)</div>
                        <div class="sig-note">CÔNG TY CỔ PHẦN CÔNG NGHỆ & BÁN LẺ PHISHOP</div>
                        <div class="sig-stamp-box">
                            <div class="digital-stamp">
                                <div class="stamp-circle">
                                    <div class="stamp-inner-text">★ CÔNG TY CP CÔNG NGHỆ & BÁN LẺ PHISHOP ★</div>
                                    <div class="stamp-sub-text">MST: 0317892345</div>
                                    <div class="stamp-verified-tag">✓ ĐÃ KÝ SỐ VIETTEL-CA</div>
                                </div>
                            </div>
                            <div class="sig-name">Quách Đại Phi</div>
                            <div class="sig-time">Thời gian ký: ${new Date(c.signatures?.party_a?.signed_time || c.created_at).toLocaleString('vi-VN')}</div>
                        </div>
                    </div>

                    <div class="sig-col sig-party-b">
                        <div class="sig-role">ĐẠI DIỆN BÊN MUA & BÊN VAY (BÊN B)</div>
                        <div class="sig-note">KHÁCH HÀNG ĐỨNG TÊN HỢP ĐỒNG</div>
                        <div class="sig-buyer-box">
                            <div class="buyer-signed-badge">
                                <span>🔒</span>
                                <span>XÁC THỰC ĐIỆN TỬ OTP THÀNH CÔNG</span>
                            </div>
                            <div class="buyer-otp-code">Mã bảo mật: <strong>${c.signatures?.party_b?.otp_code || 'OTP-SECURE-88992'}</strong></div>
                            <div class="sig-name highlight-txt">${c.party_b.full_name}</div>
                            <div class="sig-time">Thời gian ký: ${new Date(c.signatures?.party_b?.signed_time || c.created_at).toLocaleString('vi-VN')}</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}


// ============================================================
//  SEPAY PAYMENT GATEWAY INTEGRATION (CỔNG THANH TOÁN SEPAY)
// ============================================================
let currentSepayOrder = null;
let sepayPollInterval = null;
let sepayCountdownInterval = null;
let sepayCachedConfig = null;

async function fetchSepayConfig() {
    if (sepayCachedConfig) return sepayCachedConfig;
    try {
        const res = await fetch(`${API}/sepay/config`);
        const data = await res.json();
        if (data.success && data.data) {
            sepayCachedConfig = data.data;
            return sepayCachedConfig;
        }
    } catch (e) {
        console.warn('Không thể tải cấu hình SePay từ server, dùng cấu hình mặc định:', e);
    }
    sepayCachedConfig = {
        bank: 'MBBank',
        accountNumber: '0937869128',
        accountName: 'QUACH DAI PHI',
        qrTemplate: 'compact'
    };
    return sepayCachedConfig;
}

async function openSepayPaymentPage(order) {
    currentSepayOrder = order;
    const config = await fetchSepayConfig();

    const orderId = order.id;
    const totalAmount = parseFloat(order.total_amount) || 0;
    const memo = `DH${orderId}`;

    const titleEl = $('#sepay-order-id-title');
    const statusPill = $('#sepay-status-pill');
    const bankEl = $('#sepay-bank-name');
    const accNameEl = $('#sepay-account-name');
    const accNumEl = $('#sepay-account-number');
    const amountDispEl = $('#sepay-amount-display');
    const amountRawEl = $('#sepay-amount-raw');
    const memoEl = $('#sepay-transfer-memo');
    const memoInlineEl = $('#sepay-transfer-memo-inline');
    const qrImg = $('#sepay-qr-image');
    const downloadBtn = $('#sepay-btn-download-qr');
    const listenText = $('#sepay-listen-text');

    if (titleEl) titleEl.textContent = orderId;
    if (statusPill) {
        statusPill.className = 'sepay-status-pill waiting';
        statusPill.textContent = '⏳ Chờ thanh toán';
    }
    if (bankEl) bankEl.textContent = config.bank || 'MBBank';
    if (accNameEl) accNameEl.textContent = config.accountName || 'QUACH DAI PHI';
    if (accNumEl) accNumEl.textContent = config.accountNumber || '0937869128';
    if (amountDispEl) amountDispEl.textContent = fmt(totalAmount);
    if (amountRawEl) amountRawEl.textContent = Math.round(totalAmount);
    if (memoEl) memoEl.textContent = memo;
    if (memoInlineEl) memoInlineEl.textContent = memo;
    if (listenText) listenText.textContent = 'Đang lắng nghe giao dịch từ SePay...';

    // Xây dựng URL mã QR động của SePay (VietQR)
    const qrUrl = `https://qr.sepay.vn/img?acc=${encodeURIComponent(config.accountNumber)}&bank=${encodeURIComponent(config.bank)}&amount=${Math.round(totalAmount)}&des=${encodeURIComponent(memo)}&template=${config.qrTemplate || 'compact'}`;

    if (qrImg) {
        qrImg.src = qrUrl;
    }
    if (downloadBtn) {
        downloadBtn.href = qrUrl;
    }

    navigateTo('sepay-payment');
    startSepayPolling(orderId);
}

function startSepayCountdown(durationSeconds) {
    if (sepayCountdownInterval) clearInterval(sepayCountdownInterval);
    let remaining = durationSeconds;
    const timerEl = $('#sepay-countdown-timer');

    const updateDisplay = () => {
        const mins = Math.floor(remaining / 60);
        const secs = remaining % 60;
        if (timerEl) {
            timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        if (remaining <= 0) {
            clearInterval(sepayCountdownInterval);
            if (timerEl) timerEl.textContent = 'Đã hết hạn';
            showToast('Đơn hàng đã hết thời gian chờ thanh toán QR.', 'error');
            stopSepayPolling();
        }
        remaining--;
    };

    updateDisplay();
    sepayCountdownInterval = setInterval(updateDisplay, 1000);
}

function stopSepayPolling() {
    if (sepayPollInterval) {
        clearInterval(sepayPollInterval);
        sepayPollInterval = null;
    }
    if (sepayCountdownInterval) {
        clearInterval(sepayCountdownInterval);
        sepayCountdownInterval = null;
    }
}

function startSepayPolling(orderId) {
    stopSepayPolling();
    startSepayCountdown(15 * 60);

    sepayPollInterval = setInterval(async () => {
        try {
            const res = await fetch(`${API}/sepay/status/${orderId}`);
            if (!res.ok) return;
            const data = await res.json();
            if (data.success && data.data && data.data.isPaid) {
                stopSepayPolling();
                handleSepayPaymentSuccess(data.data);
            }
        } catch (e) {
            console.error('Lỗi kiểm tra trạng thái SePay:', e);
        }
    }, 2500);
}

async function confirmTransferPaidWaitingApproval() {
    if (!currentSepayOrder) {
        showToast('Không tìm thấy thông tin đơn hàng hiện tại.', 'error');
        return;
    }
    const orderId = currentSepayOrder.id;
    stopSepayPolling();

    try {
        showToast('Đang gửi xác nhận chuyển khoản đến hệ thống...', 'info');
        await fetch(`${API}/sepay/confirm-transfer`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(state.token ? { 'Authorization': `Bearer ${state.token}` } : {})
            },
            body: JSON.stringify({ orderId })
        });
    } catch (e) {
        console.warn('Lỗi gửi xác nhận chuyển khoản:', e);
    }

    const titleEl = $('#order-success-title');
    const descEl = $('#success-order-desc');
    const statusEl = $('#success-order-status');
    const codeEl = $('#success-order-code');
    const custNameEl = $('#success-customer-name');
    const phoneEl = $('#success-phone');
    const addrEl = $('#success-address');
    const methodEl = $('#success-pay-method');
    const totalEl = $('#success-total');
    const contractBox = $('#success-contract-action-box');

    if (titleEl) titleEl.textContent = '🎉 Đã gửi xác nhận thanh toán thành công!';
    if (codeEl) codeEl.textContent = `Mã đơn hàng: #DH-${orderId}`;
    if (statusEl) {
        statusEl.innerHTML = `<span style="background:#fef3c7;color:#b45309;padding:5px 14px;border-radius:100px;font-size:12.5px;font-weight:700">⏳ Đang đợi Admin duyệt thanh toán</span>`;
    }
    if (descEl) {
        descEl.innerHTML = `Cảm ơn bạn! Thông tin chuyển khoản cho đơn hàng <strong>#DH-${orderId}</strong> đã được ghi nhận. Hệ thống đang ở trạng thái: <strong>ĐÃ GỬI THANH TOÁN - ĐỢI ADMIN DUYỆT</strong>. Quản trị viên sẽ kiểm tra sao kê ngân hàng và phê duyệt đơn hàng của bạn ngay khi nhận được tiền.`;
    }
    if (custNameEl) custNameEl.textContent = currentSepayOrder.customer_name || (state.user ? state.user.full_name : '---');
    if (phoneEl) phoneEl.textContent = currentSepayOrder.phone || '---';
    if (addrEl) addrEl.textContent = currentSepayOrder.shipping_address || '---';
    if (methodEl) methodEl.textContent = 'Thanh toán qua mã QR (VietQR / SePay)';
    if (totalEl) totalEl.textContent = fmt(currentSepayOrder.total_amount);
    if (contractBox) contractBox.style.display = 'none';

    navigateTo('order-success');
    refreshNotificationsBadge();
    showToast(`🎉 Đã gửi xác nhận thanh toán đơn #${orderId}! Đang đợi Admin duyệt.`, 'success');
}

async function checkSepayStatusManually() {
    if (!currentSepayOrder) return;
    showToast('Đang kiểm tra giao dịch từ SePay...', 'info');
    try {
        const res = await fetch(`${API}/sepay/status/${currentSepayOrder.id}`);
        const data = await res.json();
        if (data.success && data.data && data.data.isPaid) {
            stopSepayPolling();
            handleSepayPaymentSuccess(data.data);
        } else {
            showToast(`Chưa nhận được thanh toán tự động qua SePay cho đơn #${currentSepayOrder.id}.`, 'warning');
            if (confirm(`Chưa có tín hiệu biến động số dư tự động từ ngân hàng cho đơn #${currentSepayOrder.id}.\n\nBạn có muốn gửi xác nhận "Đã chuyển khoản" để Quản trị viên (Admin) duyệt đơn hàng ngay không?`)) {
                confirmTransferPaidWaitingApproval();
            }
        }
    } catch (e) {
        showToast('Không thể kết nối đến máy chủ để kiểm tra trạng thái.', 'error');
    }
}

async function simulateSepayPaymentAction() {
    if (!currentSepayOrder) return;
    try {
        showToast('Đang gửi tín hiệu giả lập thanh toán SePay...', 'info');
        const res = await fetch(`${API}/sepay/simulate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: currentSepayOrder.id })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Giả lập SePay thành công! Hệ thống đang kích hoạt đơn hàng...', 'success');
            setTimeout(() => {
                checkSepayStatusManually();
            }, 600);
        } else {
            showToast(data.message || 'Lỗi khi kích hoạt giả lập SePay.', 'error');
        }
    } catch (e) {
        showToast('Lỗi máy chủ khi giả lập SePay.', 'error');
    }
}

function handleSepayPaymentSuccess(orderData) {
    const statusPill = $('#sepay-status-pill');
    const listenText = $('#sepay-listen-text');
    if (statusPill) {
        statusPill.className = 'sepay-status-pill success';
        statusPill.textContent = '✓ Thanh toán thành công';
    }
    if (listenText) {
        listenText.textContent = '✅ Đã nhận tiền thành công từ SePay!';
    }

    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
        osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.5);
    } catch (e) {}

    showToast(`🎉 Đơn hàng #${orderData.orderId} đã thanh toán thành công qua SePay!`, 'success');

    setTimeout(() => {
        const titleEl = $('#order-success-title');
        const descEl = $('#success-order-desc');
        const statusEl = $('#success-order-status');
        const codeEl = $('#success-order-code');
        const custNameEl = $('#success-customer-name');
        const phoneEl = $('#success-phone');
        const addrEl = $('#success-address');
        const methodEl = $('#success-pay-method');
        const totalEl = $('#success-total');
        const contractBox = $('#success-contract-action-box');

        if (titleEl) titleEl.textContent = '🎉 Thanh toán qua mã QR thành công!';
        if (codeEl) codeEl.textContent = `Mã đơn hàng: #DH-${orderData.orderId}`;
        if (statusEl) {
            statusEl.innerHTML = `<span style="background:#dcfce7;color:#16a34a;padding:5px 14px;border-radius:100px;font-size:12.5px;font-weight:700">✓ Đã thanh toán - Đợi Admin duyệt giao hàng</span>`;
        }
        if (descEl) {
            descEl.innerHTML = `Giao dịch đã được hệ thống SePay ghi nhận thành công 100%! Đơn hàng đang được Admin kiểm tra và chuẩn bị xuất kho giao hàng.`;
        }
        if (custNameEl && currentSepayOrder) custNameEl.textContent = currentSepayOrder.customer_name || (state.user ? state.user.full_name : '---');
        if (phoneEl && currentSepayOrder) phoneEl.textContent = currentSepayOrder.phone || '---';
        if (addrEl && currentSepayOrder) addrEl.textContent = currentSepayOrder.shipping_address || '---';
        if (methodEl) methodEl.textContent = 'Thanh toán qua mã QR (SePay - VietQR) [Thanh toán thành công]';
        if (totalEl) totalEl.textContent = fmt(orderData.totalAmount || (currentSepayOrder ? currentSepayOrder.total_amount : 0));
        if (contractBox) contractBox.style.display = 'none';

        navigateTo('order-success');
        refreshNotificationsBadge();
    }, 1200);
}

function copySepayField(elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const text = el.textContent.trim();
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
            showToast(`Đã sao chép: ${text}`, 'success');
        }).catch(() => {
            fallbackCopy(text);
        });
    } else {
        fallbackCopy(text);
    }
}

function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(`Đã sao chép: ${text}`, 'success');
}

function resumeSepayPayment(orderId, totalAmount) {
    const dummyOrder = {
        id: orderId,
        total_amount: totalAmount,
    };
    openSepayPaymentPage(dummyOrder);
}

// RENDER LỊCH SỬ ĐƠN HÀNG CỦA USER
let currentOrderTab = 'all';

function filterOrderTab(tab) {
    currentOrderTab = tab;
    const btnAll = $('#tab-order-filter-all');
    const btnInst = $('#tab-order-filter-installment');
    if (btnAll) btnAll.classList.toggle('active', tab === 'all');
    if (btnInst) btnInst.classList.toggle('active', tab === 'installment');
    renderOrders();
}
window.filterOrderTab = filterOrderTab;

async function renderOrders() {
    const container = $('#orders-container');
    if (!container) return;
    if (!state.user) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">${emptyBoxSvg()}</div>
                <p>Vui lòng đăng nhập để xem lịch sử đơn hàng của bạn.</p>
                <button class="btn-hero-primary" style="margin-top:12px" onclick="openModal('login')">Đăng nhập</button>
            </div>
        `;
        return;
    }

    container.innerHTML = '<div class="spinner"></div>';
    const res = await fetchMyOrders();

    if (!res.success || !res.data || res.data.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">${emptyBoxSvg()}</div>
                <p>Bạn chưa có đơn hàng nào.</p>
                <button class="btn-hero-primary" style="margin-top:12px" onclick="navigateTo('products')">Mua sắm ngay</button>
            </div>
        `;
        return;
    }

    let ordersList = res.data;
    if (currentOrderTab === 'installment') {
        ordersList = res.data.filter(o => 
            o.payment_method === 'installment' || 
            Boolean(o.contract_number) || 
            Boolean(o.installment_id) ||
            Boolean(o.installment_status)
        );
        if (ordersList.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon">${emptyBoxSvg()}</div>
                    <p>Bạn chưa có hồ sơ mua trả góp nào.</p>
                    <button class="btn-hero-primary" style="margin-top:12px" onclick="navigateTo('products')">Khám phá điện thoại trả góp 0%</button>
                </div>
            `;
            return;
        }
    }

    const statusBadge = (s, method) => {
        if (s === 'approved' || s === 'Đã duyệt') {
            return method === 'installment'
                ? `<span style="background:#dcfce7;color:#16a34a;padding:4px 12px;border-radius:100px;font-size:11.5px;font-weight:700">✓ Đã duyệt hồ sơ trả góp</span>`
                : `<span style="background:#dcfce7;color:#16a34a;padding:4px 12px;border-radius:100px;font-size:11.5px;font-weight:700">✓ Đã duyệt</span>`;
        }
        if (s === 'pending') {
            return method === 'installment'
                ? `<span style="background:#fef3c7;color:#b45309;padding:3px 10px;border-radius:100px;font-size:11.5px;font-weight:700">⏳ Đợi Admin duyệt hồ sơ</span>`
                : `<span style="background:#fef3c7;color:#b45309;padding:3px 10px;border-radius:100px;font-size:11.5px;font-weight:700">⏳ Đợi Admin duyệt</span>`;
        }
        const map = {
            approved:                ['#dcfce7', '#16a34a', '✓ Đã duyệt hồ sơ trả góp'],
            'Đã duyệt':              ['#dcfce7', '#16a34a', '✓ Đã duyệt hồ sơ trả góp'],
            'Chờ xác nhận':          ['#fef3c7', '#b45309', '⏳ Đợi Admin duyệt'],
            'Chờ duyệt':             ['#fef3c7', '#b45309', '⏳ Đợi Admin duyệt'],
            'Chờ thanh toán':        ['#eff6ff', '#0284c7', '⏳ Đã tạo đơn - Chờ quét QR'],
            awaiting_payment:        ['#eff6ff', '#0284c7', '⏳ Chờ thanh toán QR'],
            awaiting_approval:       ['#fef3c7', '#b45309', '⏳ Đợi Admin duyệt'],
            'Thanh toán thành công': ['#dcfce7', '#16a34a', '✓ Đã thanh toán thành công'],
            'Đã thanh toán':         ['#dcfce7', '#16a34a', '✓ Đã thanh toán'],
            paid:                    ['#dcfce7', '#16a34a', '✓ Đã thanh toán'],
            processing:              ['#e0f2fe', '#0284c7', 'Đang xử lý'],
            shipping:                ['#f3e8ff', '#9333ea', 'Đang giao hàng'],
            completed:               ['#dcfce7', '#16a34a', 'Đã hoàn tất'],
            cancelled:               ['#fee2e2', '#dc2626', 'Đã hủy'],
            rejected:                ['#fee2e2', '#dc2626', 'Hồ sơ bị từ chối'],
            need_info:               ['#fef3c7', '#b45309', 'Cần bổ sung hồ sơ'],
        };
        const [bg, col, label] = map[s] || ['#f3f4f6', '#4b5563', s];
        return `<span style="background:${bg};color:${col};padding:3px 10px;border-radius:100px;font-size:11.5px;font-weight:700;letter-spacing:.3px">${label}</span>`;
    };

    container.innerHTML = ordersList.map(order => {
        const dateStr = new Date(order.created_at).toLocaleDateString('vi-VN', {
            hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
        });

        const isInstallmentMethod = (order.payment_method === 'installment' || Boolean(order.contract_number) || Boolean(order.installment_id));
        const effectiveStatus = (isInstallmentMethod && (order.installment_status === 'approved' || order.status === 'approved'))
            ? 'approved'
            : (order.status || 'pending');

        const itemsHtml = (order.items || []).map(i => `
            <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-bottom:1px dashed var(--gray-100)">
                <div>
                    <div>• <strong>${i.product_name}</strong> <span style="color:var(--gray-400)">× ${i.quantity}</span></div>
                    ${i.color || i.storage ? `<div style="font-size:11.5px;color:var(--gray-600);margin-left:10px">Phân loại: <span style="color:var(--black);font-weight:600">${[i.color, i.storage].filter(Boolean).join(' • ')}</span></div>` : ''}
                </div>
                <strong>${fmt(i.price * i.quantity)}</strong>
            </div>
        `).join('');

        const isAwaitingPay = (order.status === 'Chờ thanh toán' || order.status === 'awaiting_payment');
        const payActionBtn = isAwaitingPay ? `
            <div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--gray-200);display:flex;justify-content:flex-end">
                <button class="btn-hero-primary" style="font-size:12.5px;padding:6px 14px;display:flex;align-items:center;gap:6px"
                        onclick="resumeSepayPayment(${order.id}, ${order.total_amount})">
                    📲 Quét mã QR thanh toán ngay →
                </button>
            </div>
        ` : '';

        const isSepayMethod = (order.payment_method === 'sepay' || order.payment_method === 'bank');
        const payMethodLabel = isSepayMethod
            ? 'Thanh toán qua mã QR (SePay - VietQR)'
            : (isInstallmentMethod
                ? `Thanh toán Trả góp (${order.term_months || 6} tháng - ${order.installment_provider || (order.installment_method === 'credit_card' ? 'Thẻ tín dụng' : 'Công ty tài chính')})`
                : 'Thanh toán khi nhận hàng (COD)');

        const isApprovedInst = (effectiveStatus === 'approved');
        const contractActionBtn = isInstallmentMethod ? `
            <div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--gray-200);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div style="font-size:12px;color:${isApprovedInst ? '#047857' : '#b45309'};background:${isApprovedInst ? '#ecfdf5' : '#fef3c7'};border:1px solid ${isApprovedInst ? '#a7f3d0' : '#fde68a'};padding:4px 10px;border-radius:6px;font-weight:700">
                    📑 Số HĐ: ${order.contract_number || ('HĐTG-2026-' + order.id)} • Góp ${fmt(order.monthly_payment || Math.round(order.total_amount / (order.term_months || 6)))}/tháng ${isApprovedInst ? ' (✓ Đã duyệt)' : ' (⏳ Chờ duyệt)'}
                </div>
                <button class="btn-hero-outline" style="font-size:12px;padding:6px 14px;display:flex;align-items:center;gap:6px"
                        onclick="viewOrderContract(${order.order_id || order.id})">
                    📄 Xem Hợp Đồng Trả Góp (${isApprovedInst ? 'Đã duyệt ✓' : 'Ký số'}) →
                </button>
            </div>
            ${isApprovedInst ? `
                <div style="margin-top:8px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 12px;font-size:12px;color:#15803d;display:flex;align-items:center;gap:6px">
                    <span>🎉</span>
                    <span><strong>Chúc mừng!</strong> Hồ sơ mua trả góp của bạn đã được Admin phê duyệt thành công. Cửa hàng đang chuẩn bị sản phẩm để giao đến bạn!</span>
                </div>
            ` : ''}
        ` : '';

        return `
            <div style="background:#fff;border:1px solid var(--gray-200);border-radius:12px;padding:18px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,.03)">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--gray-100)">
                    <div>
                        <strong style="font-size:15px;color:var(--black)">Đơn hàng #DH-${order.id}</strong>
                        <div style="font-size:12px;color:var(--gray-400);margin-top:2px">Thời gian đặt: ${dateStr}</div>
                    </div>
                    <div>${statusBadge(effectiveStatus, order.payment_method)}</div>
                </div>

                <div style="margin-bottom:12px">
                    ${itemsHtml}
                </div>

                <div style="background:#f8fafc;padding:10px 14px;border-radius:8px;font-size:12.5px;color:var(--gray-600);margin-bottom:12px">
                    <div>📍 <strong>Địa chỉ nhận hàng:</strong> ${order.shipping_address}</div>
                    <div style="margin-top:4px">💳 <strong>Hình thức:</strong> ${payMethodLabel}</div>
                </div>

                <div style="display:flex;justify-content:space-between;align-items:center">
                    <span style="font-size:13px;color:var(--gray-600)">Tổng tiền thanh toán:</span>
                    <strong style="font-size:16px;color:var(--accent)">${fmt(order.total_amount)}</strong>
                </div>

                ${payActionBtn}
                ${contractActionBtn}
            </div>
        `;
    }).join('');
}


// ============================================================
//  USER PROFILE & NOTIFICATIONS (TÀI KHOẢN & HỘP THƯ)
// ============================================================

function switchProfileTab(tabName) {
    const tabs = ['info', 'password', 'notifications', 'supports'];
    tabs.forEach(t => {
        const btn = $(`#tab-btn-${t}`);
        const content = $(`#tab-content-${t}`);
        if (btn) btn.classList.toggle('active', t === tabName);
        if (content) content.style.display = (t === tabName) ? 'block' : 'none';
    });

    if (tabName === 'notifications') loadUserNotifications();
    if (tabName === 'supports') loadUserSupports();
}

async function loadUserProfile() {
    if (!state.user || !state.token) return;

    try {
        const res = await fetch(`${API}/user/profile`, {
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const data = await res.json();
        if (!data.success) return;

        const u = data.data;

        // Cập nhật card tóm tắt
        const nameEl = $('#profile-display-name');
        const emailEl = $('#profile-display-email');
        const charEl = $('#profile-avatar-char');
        const roleEl = $('#profile-display-role');
        const createdEl = $('#profile-display-created');

        if (nameEl) nameEl.textContent = u.full_name;
        if (emailEl) emailEl.textContent = u.email;
        if (charEl) charEl.textContent = u.full_name.charAt(0).toUpperCase();
        if (roleEl) roleEl.textContent = u.role === 'admin' ? 'Quản trị viên' : (u.role === 'warehouse' ? 'Thủ kho' : (u.role === 'sales' ? 'Kinh doanh' : 'Khách hàng'));
        if (createdEl && u.created_at) {
            createdEl.textContent = `Tham gia: ${new Date(u.created_at).toLocaleDateString('vi-VN')}`;
        }

        // Cập nhật Form
        const inpName = $('#prof-inp-name');
        const inpEmail = $('#prof-inp-email');
        const inpPhone = $('#prof-inp-phone');
        const inpAddress = $('#prof-inp-address');

        if (inpName) inpName.value = u.full_name || '';
        if (inpEmail) inpEmail.value = u.email || '';
        if (inpPhone) inpPhone.value = u.phone || '';
        if (inpAddress) inpAddress.value = u.address || '';

    } catch (e) {
        console.error('❌ Lỗi loadUserProfile:', e);
    }
}

async function saveUserProfile() {
    const inpName = $('#prof-inp-name');
    const inpEmail = $('#prof-inp-email');
    const inpPhone = $('#prof-inp-phone');
    const inpAddress = $('#prof-inp-address');
    const errBox = $('#profile-info-error');

    const errName = validateFullName(inpName?.value);
    const errEmail = validateEmail(inpEmail?.value);
    const phoneVal = cleanClientInput(inpPhone?.value);
    const errPhone = phoneVal ? validateVNPhone(phoneVal) : '';

    setFieldError(inpName, $('#err-prof-name'), errName);
    setFieldError(inpEmail, $('#err-prof-email'), errEmail);
    setFieldError(inpPhone, $('#err-prof-phone'), errPhone);

    if (errName || errEmail || errPhone) {
        if (errBox) {
            errBox.textContent = 'Vui lòng kiểm tra các trường bị lỗi viền đỏ.';
            errBox.style.display = 'block';
        }
        return;
    }
    if (errBox) errBox.style.display = 'none';

    const btn = $('#btn-save-profile');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu thông tin...'; }

    try {
        const res = await fetch(`${API}/user/profile`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({
                full_name: cleanClientInput(inpName.value),
                email: cleanClientInput(inpEmail.value).toLowerCase(),
                phone: phoneVal ? phoneVal.replace(/[\s.-]/g, '') : '',
                address: cleanClientInput(inpAddress?.value || '')
            })
        });

        const data = await res.json();
        if (btn) { btn.disabled = false; btn.textContent = '💾 Lưu thay đổi thông tin'; }

        if (!res.ok || !data.success) {
            if (data.errors) {
                if (data.errors.full_name) setFieldError(inpName, $('#err-prof-name'), data.errors.full_name);
                if (data.errors.email) setFieldError(inpEmail, $('#err-prof-email'), data.errors.email);
                if (data.errors.phone) setFieldError(inpPhone, $('#err-prof-phone'), data.errors.phone);
            }
            if (errBox) {
                errBox.textContent = data.message || 'Lỗi cập nhật thông tin.';
                errBox.style.display = 'block';
            }
            return;
        }

        // Cập nhật State
        state.user = {
            ...state.user,
            full_name: data.data.full_name,
            email: data.data.email,
            phone: data.data.phone,
            address: data.data.address
        };
        localStorage.setItem('phi_user', JSON.stringify(state.user));
        updateNavAuth();
        loadUserProfile();
        showToast('Cập nhật thông tin cá nhân thành công!', 'success');

    } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '💾 Lưu thay đổi thông tin'; }
        showToast('Không thể kết nối đến máy chủ.', 'error');
    }
}

async function changeUserPassword() {
    const inpOld = $('#prof-inp-oldpass');
    const inpNew = $('#prof-inp-newpass');
    const inpConf = $('#prof-inp-confirmpass');
    const errBox = $('#profile-pass-error');

    const oldVal = inpOld?.value || '';
    const newVal = inpNew?.value || '';
    const confVal = inpConf?.value || '';

    const errOld = !oldVal ? 'Vui lòng nhập mật khẩu hiện tại.' : '';
    const errNew = !newVal ? 'Vui lòng nhập mật khẩu mới.' : (newVal.length < 6 ? 'Mật khẩu mới phải từ 6 ký tự.' : '');
    const errConf = newVal !== confVal ? 'Mật khẩu xác nhận không khớp.' : '';

    setFieldError(inpOld, $('#err-prof-oldpass'), errOld);
    setFieldError(inpNew, $('#err-prof-newpass'), errNew);
    setFieldError(inpConf, $('#err-prof-confirmpass'), errConf);

    if (errOld || errNew || errConf) {
        if (errBox) {
            errBox.textContent = 'Vui lòng nhập đúng và đủ thông tin đổi mật khẩu.';
            errBox.style.display = 'block';
        }
        return;
    }
    if (errBox) errBox.style.display = 'none';

    const btn = $('#btn-save-password');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang xử lý...'; }

    try {
        const res = await fetch(`${API}/user/change-password`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({
                old_password: oldVal,
                new_password: newVal,
                confirm_password: confVal
            })
        });

        const data = await res.json();
        if (btn) { btn.disabled = false; btn.textContent = '🔑 Cập nhật mật khẩu mới'; }

        if (!res.ok || !data.success) {
            if (data.errors?.old_password) setFieldError(inpOld, $('#err-prof-oldpass'), data.errors.old_password);
            if (errBox) {
                errBox.textContent = data.message || 'Đổi mật khẩu thất bại.';
                errBox.style.display = 'block';
            }
            return;
        }

        if (inpOld) inpOld.value = '';
        if (inpNew) inpNew.value = '';
        if (inpConf) inpConf.value = '';

        showToast('Đổi mật khẩu thành công! Mật khẩu mới đã được cập nhật.', 'success');
        refreshNotificationsBadge();

    } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '🔑 Cập nhật mật khẩu mới'; }
        showToast('Không thể kết nối đến máy chủ.', 'error');
    }
}

// HỘP THƯ & THÔNG BÁO TỪ ADMIN
async function loadUserNotifications() {
    const container = $('#profile-notifs-container');
    if (!container) return;

    container.innerHTML = '<div class="spinner"></div>';

    try {
        const res = await fetch(`${API}/user/notifications`, {
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const data = await res.json();
        if (!data.success) {
            container.innerHTML = `<p style="color:var(--gray-600)">Không thể tải thông báo.</p>`;
            return;
        }

        // Cập nhật số chưa đọc
        updateNotifBadges(data.unread_count);

        if (!data.data || data.data.length === 0) {
            container.innerHTML = `
                <div class="empty-state" style="padding:32px 10px">
                    <div style="font-size:42px;margin-bottom:10px">📭</div>
                    <p style="font-size:14px;color:var(--gray-600)">Hộp thư của bạn chưa có thông báo nào.</p>
                </div>
            `;
            return;
        }

        const tagLabel = (t) => {
            if (t === 'admin_reply') return '<span class="notif-tag admin_reply">💬 Phản hồi CSKH</span>';
            if (t === 'order_status') return '<span class="notif-tag order_status">📦 Cập nhật đơn hàng</span>';
            return '<span class="notif-tag system">🔔 Thông báo hệ thống</span>';
        };

        container.innerHTML = data.data.map(n => {
            const timeStr = new Date(n.created_at).toLocaleDateString('vi-VN', {
                hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
            });

            return `
                <div class="notif-card ${n.is_read ? 'read' : 'unread'}" id="notif-card-${n.id}">
                    <div class="notif-card-header">
                        <div class="notif-card-title">
                            ${tagLabel(n.type)}
                            <span>${n.title}</span>
                            ${!n.is_read ? '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#2563eb"></span>' : ''}
                        </div>
                        <div class="notif-time">${timeStr}</div>
                    </div>
                    <div class="notif-card-body">
                        ${n.message}
                    </div>
                    <div class="notif-card-actions">
                        ${!n.is_read ? `
                            <button class="btn-mark-read" onclick="markNotificationAsRead(${n.id})">
                                ✓ Đánh dấu đã đọc
                            </button>
                        ` : '<span style="font-size:12px;color:var(--gray-400)">✓ Đã đọc</span>'}
                    </div>
                </div>
            `;
        }).join('');

    } catch (e) {
        container.innerHTML = `<p style="color:var(--gray-600)">Không thể kết nối đến máy chủ.</p>`;
    }
}

async function markNotificationAsRead(id) {
    try {
        await fetch(`${API}/user/notifications/${id}/read`, {
            method: 'PATCH',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        loadUserNotifications();
    } catch (e) {
        console.error(e);
    }
}

async function markAllNotificationsAsRead() {
    try {
        await fetch(`${API}/user/notifications/read-all`, {
            method: 'PATCH',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        showToast('Đã đánh dấu tất cả thông báo là đã đọc.', 'success');
        loadUserNotifications();
    } catch (e) {
        console.error(e);
    }
}

async function refreshNotificationsBadge() {
    if (!state.user || !state.token) return;
    try {
        const res = await fetch(`${API}/user/notifications`, {
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const data = await res.json();
        if (data.success) {
            updateNotifBadges(data.unread_count);
        }
    } catch (e) {}
}

function updateNotifBadges(count) {
    const navBadge = $('#nav-notif-badge');
    const dropBadge = $('#dropdown-notif-count');
    const tabBadge = $('#profile-tab-notif-count');

    const show = count > 0;
    const txt = count > 99 ? '99+' : count;

    if (navBadge) {
        navBadge.textContent = txt;
        navBadge.classList.toggle('show', show);
    }
    if (dropBadge) {
        dropBadge.textContent = txt;
        dropBadge.style.display = show ? 'inline-block' : 'none';
    }
    if (tabBadge) {
        tabBadge.textContent = txt;
        tabBadge.style.display = show ? 'inline-block' : 'none';
    }
}

// XEM LỊCH SỬ KHIẾU NẠI & PHẢN HỒI CSKH
async function loadUserSupports() {
    const container = $('#profile-supports-container');
    if (!container) return;

    container.innerHTML = '<div class="spinner"></div>';

    try {
        const res = await fetch(`${API}/user/my-supports`, {
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const data = await res.json();

        if (!data.success || !data.data || data.data.length === 0) {
            container.innerHTML = `
                <div class="empty-state" style="padding:32px 10px">
                    <div style="font-size:42px;margin-bottom:10px">💬</div>
                    <p style="font-size:14px;color:var(--gray-600)">Bạn chưa gửi phiếu khiếu nại hoặc hỗ trợ nào.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = data.data.map(s => {
            const timeStr = new Date(s.created_at).toLocaleDateString('vi-VN', {
                hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
            });

            return `
                <div style="background:#fff;border:1px solid var(--gray-200);border-radius:12px;padding:18px;margin-bottom:14px">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                        <div>
                            <span style="font-size:11px;font-weight:700;color:var(--gray-400)">MÃ PHIẾU: #CSKH-${s.id}</span>
                            <h4 style="font-size:15px;font-weight:800;color:var(--black);margin-top:2px">${s.subject || 'Yêu cầu hỗ trợ'}</h4>
                        </div>
                        <div>
                            ${s.status === 'processed'
                                ? '<span style="background:#dcfce7;color:#16a34a;padding:3px 10px;border-radius:100px;font-size:11.5px;font-weight:700">✓ Đã giải quyết</span>'
                                : '<span style="background:#fef3c7;color:#d97706;padding:3px 10px;border-radius:100px;font-size:11.5px;font-weight:700">⏳ Chờ phản hồi</span>'
                            }
                        </div>
                    </div>

                    <div style="font-size:13px;color:var(--gray-600);background:#f8fafc;padding:12px;border-radius:8px;line-height:1.55;margin-bottom:12px">
                        <strong>Nội dung bạn gửi:</strong><br>
                        ${s.message}
                        <div style="font-size:11.5px;color:var(--gray-400);margin-top:6px">${timeStr}</div>
                    </div>

                    ${s.admin_reply ? `
                        <div style="background:#eff6ff;border:1.5px solid #bfdbfe;border-radius:8px;padding:12px;font-size:13px;color:#1e3a8a;line-height:1.55">
                            <div style="font-weight:800;color:#1d4ed8;margin-bottom:4px;display:flex;align-items:center;gap:6px">
                                <span>🛡️ Phản hồi chính thức từ Quản trị viên PhiShop:</span>
                            </div>
                            ${s.admin_reply}
                        </div>
                    ` : `
                        <div style="font-size:12px;color:var(--gray-400);font-style:italic">
                            Chuyên viên CSKH đang thẩm tra nội dung khiếu nại và sẽ phản hồi sớm nhất qua Hộp thư này.
                        </div>
                    `}
                </div>
            `;
        }).join('');

    } catch (e) {
        container.innerHTML = `<p style="color:var(--gray-600)">Không thể kết nối đến máy chủ.</p>`;
    }
}


// ============================================================
//  SEARCH
// ============================================================
function doSearch(q) {
    if (!q.trim()) { applyFilter(state.filter); return; }
    navigateTo('products');
    const filtered = state.products.filter(p =>
        p.name.toLowerCase().includes(q.toLowerCase()) ||
        p.brand.toLowerCase().includes(q.toLowerCase())
    );

    if (state.sort === 'asc') {
        filtered.sort((a, b) => a.price - b.price);
    } else if (state.sort === 'desc') {
        filtered.sort((a, b) => b.price - a.price);
    }

    renderGrid(filtered, 'product-grid');
}

// ============================================================
//  KHỞI ĐỘNG ỨNG DỤNG
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
    // Cập nhật nav theo trạng thái đăng nhập
    updateNavAuth();
    updateCartBadge();

    // Tải sản phẩm nổi bật ở trang chủ
    await renderHomeFeatured();

    // Điều hướng trang mặc định
    navigateTo('home');

    // Đóng dropdown khi click ra ngoài
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.user-menu')) closeUserMenu();
        if (e.target === $('#modal-overlay')) closeModal();
    });

    // Tìm kiếm khi nhấn Enter
    $('#search-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSearch(e.target.value);
    });
});
