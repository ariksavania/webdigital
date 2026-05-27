// Load products on page load
let allProducts = [];
let activeCategory = 'Produk Digital';

document.addEventListener('DOMContentLoaded', () => {
    setupCategoryFilters();
    loadProducts();
});

function normalizeCategory(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'source code') return 'Source Code';
    if (raw === 'char pointblank') return 'Char Pointblank';
    return 'Produk Digital';
}

function setupCategoryFilters() {
    const filterButtons = document.querySelectorAll('.filter-btn[data-category]');
    if (!filterButtons.length) return;

    filterButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const selectedCategory = normalizeCategory(btn.dataset.category);
            activeCategory = selectedCategory;

            filterButtons.forEach((item) => {
                item.classList.toggle('active', normalizeCategory(item.dataset.category) === selectedCategory);
            });

            renderProducts();
        });
    });

    filterButtons.forEach((item) => {
        item.classList.toggle('active', normalizeCategory(item.dataset.category) === activeCategory);
    });
}

function renderProducts() {
    const productsList = document.getElementById('productsList');
    if (!productsList) return;

    productsList.innerHTML = '';

    const filteredProducts = allProducts.filter((product) => {
        const matchesCategory = normalizeCategory(product.category) === activeCategory;
        return matchesCategory;
    });
    if (filteredProducts.length === 0) {
        productsList.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #64748b;">Belum ada produk di kategori ini.</p>';
        return;
    }

    filteredProducts.forEach(product => {
        const productCard = document.createElement('div');
        const stock = Number(product.stock || 0);
        const isOut = stock <= 0;
        productCard.className = `product-card${isOut ? ' is-out' : ''}`;

        const nameSafe = escapeHtml(product.name);
        const descSafe = escapeHtml(product.description);
        const imgSrc = getSafeImageSrc(product.image);
        const imageHtml = imgSrc
            ? `<img class="product-img" src="${escapeHtml(imgSrc)}" alt="${nameSafe}">`
            : `<span class="product-emoji" aria-hidden="true">🎁</span>`;
        const stockBadge = `<span class="stock-badge${isOut ? ' out' : ''}">STOK: ${stock}</span>`;

        productCard.innerHTML = `
            <div class="product-image">${imageHtml}${stockBadge}</div>
            <div class="product-info">
                <h3>${nameSafe}</h3>
                <p>${descSafe}</p>
                <div class="product-price">
                    <span class="price">Rp ${formatCurrency(product.price)}</span>
                    <span class="sold">${product.sold} Terjual</span>
                </div>
                <button class="btn btn-primary buy-now" type="button" ${isOut ? 'disabled' : ''}>${isOut ? 'Stok Habis' : 'Beli Sekarang'}</button>
            </div>
        `;

        const buyBtn = productCard.querySelector('button.buy-now');
        if (buyBtn && !isOut) {
            buyBtn.addEventListener('click', () => {
                openCheckout(product.id, product.name || '', product.price, stock);
            });
        }

        const imgEl = productCard.querySelector('img.product-img');
        if (imgEl) {
            imgEl.addEventListener('error', () => {
                const container = imgEl.parentElement;
                if (container) {
                    container.innerHTML = '<span class="product-emoji" aria-hidden="true">🎁</span>';
                }
            }, { once: true });
        }

        productsList.appendChild(productCard);
    });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getSafeImageSrc(raw) {
    const src = (raw ?? '').toString().trim();
    if (!src) return '';
    if (src.startsWith('/') || src.startsWith('http://') || src.startsWith('https://')) return src;
    return '';
}

// Fetch and display products
async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        allProducts = await response.json();

        renderProducts();
    } catch (error) {
        console.error('Error loading products:', error);
    }
}

// Format currency
function formatCurrency(value) {
    return new Intl.NumberFormat('id-ID').format(value);
}

// Scroll to products
function scrollToProducts() {
    document.getElementById('products').scrollIntoView({ behavior: 'smooth' });
}

// Open checkout modal
function openCheckout(productId, productName, productPrice, productStock = 1) {
    // Redirect to dedicated checkout page (desktop/mobile friendly)
    const params = new URLSearchParams({
        productId: String(productId || ''),
        productName: String(productName || ''),
        price: String(productPrice || ''),
        stock: String(productStock || '')
    });
    window.location.href = '/checkout?' + params.toString();
}

function getSelectedQuantity() {
    const quantityInput = document.getElementById('orderQuantity');
    const quantityRaw = Number.parseInt(quantityInput?.value || '1', 10);
    return Number.isFinite(quantityRaw) && quantityRaw > 0 ? quantityRaw : 1;
}

function setSelectedQuantity(nextQuantity) {
    const quantityInput = document.getElementById('orderQuantity');
    if (!quantityInput) return;

    const maxStock = Math.max(1, Number(window.currentOrder?.productStock || 1));
    const safeQuantity = Math.min(Math.max(1, Number.parseInt(nextQuantity, 10) || 1), maxStock);
    quantityInput.value = String(safeQuantity);
    updateCheckoutTotals();
}

function increaseQuantity() {
    setSelectedQuantity(getSelectedQuantity() + 1);
}

function decreaseQuantity() {
    setSelectedQuantity(getSelectedQuantity() - 1);
}

function updateCheckoutTotals() {
    const productPriceInput = document.getElementById('productPrice');
    const stockInfo = document.getElementById('orderStockInfo');
    if (!productPriceInput || !window.currentOrder) return;

    const quantity = getSelectedQuantity();
    const unitPrice = Number(window.currentOrder.productPrice || 0);
    const totalPrice = unitPrice * quantity;

    productPriceInput.value = `Rp ${formatCurrency(totalPrice)}`;

    if (stockInfo) {
        stockInfo.textContent = `Stok tersedia: ${window.currentOrder.productStock}`;
    }
}

// Close checkout modal
function closeCheckout() {
    document.getElementById('checkoutModal').style.display = 'none';
}

// Close modal when clicking outside
window.onclick = function(event) {
    const modal = document.getElementById('checkoutModal');
    if (event.target === modal) {
        modal.style.display = 'none';
    }
}

// Submit order
async function submitOrder() {
    const customerName = document.getElementById('customerName').value.trim();
    const customerWhatsapp = document.getElementById('customerWhatsapp').value.trim();
    const customerEmail = document.getElementById('customerEmail').value.trim();
    const paymentMethod = document.getElementById('paymentMethod').value;
    const orderQuantity = getSelectedQuantity();
    const isBalancePayment = paymentMethod.toLowerCase().includes('saldo');

    if (!customerName || !customerWhatsapp || !paymentMethod) {
        alert('Mohon isi semua field yang diperlukan!');
        return;
    }

    // Validate WhatsApp number
    if (!/^(\+62|62|0)[0-9]{9,12}$/.test(customerWhatsapp)) {
        alert('Format nomor WhatsApp tidak valid. Contoh: 6282312345678');
        return;
    }

    if (orderQuantity > Number(window.currentOrder?.productStock || 0)) {
        alert('Jumlah pembelian melebihi stok yang tersedia.');
        return;
    }

    try {
        const authToken = localStorage.getItem('authToken');
        if (isBalancePayment && !authToken) {
            alert('Pembayaran saldo web membutuhkan login. Silakan masuk terlebih dahulu.');
            return;
        }

        const headers = {
            'Content-Type': 'application/json'
        };
        if (authToken) {
            headers.Authorization = `Bearer ${authToken}`;
        }

        const response = await fetch('/api/orders', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                customer_name: customerName,
                customer_whatsapp: customerWhatsapp,
                customer_email: customerEmail,
                product_id: window.currentOrder.productId,
                quantity: orderQuantity,
                payment_method: paymentMethod
            })
        });

        const data = await response.json();

        if (data.success) {
            const orderId = data.orderId;
            const invoiceCode = data.invoiceCode || orderId;
            const totalPrice = data.totalPrice;
            
            closeCheckout();
            
            if (isBalancePayment) {
                alert(`Pembayaran saldo berhasil!\nInvoice: ${invoiceCode}`);
                // Untuk pembayaran saldo, akun akan langsung diassign.
                // Langsung redirect ke halaman 'Akun Saya' (produksi) setelah OK.
                const base = 'https://web.premiumking.cloud/my-accounts';
                const email = customerEmail || '';
                if (email) {
                    window.location.replace(base + '?email=' + encodeURIComponent(email));
                } else {
                    window.location.replace(base);
                }
                return;
            }

            // Handle QRIS payment differently
            if (paymentMethod === 'QRIS') {
                // Redirect to QRIS payment page
                window.location.href = `/payment/qris/${orderId}?code=${encodeURIComponent(invoiceCode)}`;
            } else {
                // Build payment details message
                const paymentDetails = buildPaymentDetails(paymentMethod, totalPrice);

                // Build WhatsApp message
                const message = `Halo! Saya ingin membeli ${window.currentOrder.productName}\n\n` +
                               `Invoice: ${invoiceCode}\n` +
                               `Order ID: ${orderId}\n` +
                               `Total: Rp ${formatCurrency(totalPrice)}\n` +
                               `Metode Pembayaran: ${paymentMethod}\n\n` +
                               `${paymentDetails}\n\n` +
                               `Atas nama: ${customerName}`;
                
                const adminWa = window.CONFIG?.whatsappNumber || '6281366815408';
                const whatsappUrl = `https://wa.me/${adminWa}?text=${encodeURIComponent(message)}`;
                
                alert(`Order berhasil dibuat!\nInvoice: ${invoiceCode}\n\nAnda akan dialihkan ke WhatsApp untuk verifikasi pembayaran.`);
                
                // Redirect to WhatsApp in new tab
                window.open(whatsappUrl, '_blank');

                // Open payment status page so customer can wait for admin confirmation
                setTimeout(() => {
                    window.location.href = `/payment/status/${orderId}`;
                }, 600);
            }
        } else {
            alert('Gagal membuat pesanan. Silakan coba lagi.');
        }
    } catch (error) {
        console.error('Error submitting order:', error);
        alert('Terjadi kesalahan. Silakan coba lagi.');
    }
}

// Build payment details based on payment method
function buildPaymentDetails(paymentMethod, totalPrice) {
    const details = {
        'QRIS': `Scan QRIS dengan nominal Rp ${formatCurrency(totalPrice)} melalui aplikasi e-wallet Anda.`,
        'Saldo Web': `Saldo web Anda akan dipotong sebesar Rp ${formatCurrency(totalPrice)} secara otomatis.`
    };
    
    return details[paymentMethod] || `Bayar dengan nominal Rp ${formatCurrency(totalPrice)} melalui ${paymentMethod}.`;
}
