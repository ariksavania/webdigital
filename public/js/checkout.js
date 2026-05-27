(function(){
    // Parse query params
    const qs = new URLSearchParams(window.location.search);
    const productId = qs.get('productId');
    const incomingName = qs.get('productName') || '';
    const incomingPrice = Number(qs.get('price') || 0);
    const incomingStock = Number(qs.get('stock') || 0);

    const productBlock = document.getElementById('productBlock');
    const orderSummary = document.getElementById('orderSummary');
    const buyerName = document.getElementById('buyerName');
    const buyerWhatsapp = document.getElementById('buyerWhatsapp');
    const buyerEmail = document.getElementById('buyerEmail');
    const paymentMethod = document.getElementById('paymentMethodCheckout');
    const placeOrderBtn = document.getElementById('placeOrderBtn');

    let current = {
        id: productId,
        name: incomingName,
        price: incomingPrice || 0,
        stock: Math.max(0, incomingStock || 0),
        qty: 1,
        variantLabel: ''
    };

    function formatCurrency(v){ return new Intl.NumberFormat('id-ID').format(v); }

    async function loadProduct() {
        if (!productId) {
            renderFallback();
            return;
        }
        try {
            const resp = await fetch(`/api/products/${encodeURIComponent(productId)}`);
            if (!resp.ok) throw new Error('Produk tidak ditemukan');
            const p = await resp.json();
            current.id = p.id;
            current.name = p.name || current.name;
            current.price = Number(p.price || current.price || 0);
            current.stock = Number(p.stock || current.stock || 0);
            renderProduct(p);
        } catch (e) {
            // fallback to incoming query data
            console.warn('loadProduct failed, using query params', e && e.message);
            renderProduct({ name: current.name, price: current.price, image: '', description: '' });
        }
    }

    function renderFallback(){
        productBlock.innerHTML = '<div style="padding:12px; background:#fff; border-radius:8px;">Tidak ada produk yang dipilih.</div>';
        placeOrderBtn.disabled = true;
    }

    function renderProduct(p){
        const imgSrc = p.image || '';
        const imgHtml = imgSrc ? `<img src="${imgSrc}" style="width:84px;height:84px;object-fit:cover;border-radius:8px">` : '<div style="width:84px;height:84px;border-radius:8px;background:#f1f5f9;display:inline-block"></div>';
        productBlock.innerHTML = `
            <div style="background:#fff;padding:12px;border-radius:8px;">
                <div class="product-summary">
                    ${imgHtml}
                    <div style="flex:1">
                        <strong id="checkoutProductName">${(p.name||'').replace(/</g,'&lt;')}</strong>
                        <div style="color:#64748b; font-size:13px; margin-top:6px">${(p.description||'').replace(/</g,'&lt;')}</div>
                        <div style="margin-top:8px">
                            <div style="font-weight:700">Harga: Rp <span id="checkoutUnitPrice">${formatCurrency(Number(current.price||0))}</span></div>
                        </div>
                    </div>
                </div>

                <div style="margin-top:12px">
                    <label>Jumlah</label>
                    <div class="qty-controls" style="margin-top:6px">
                        <button class="btn-ghost" id="qtyMinus">-</button>
                        <input id="qtyInput" type="number" value="1" min="1" style="width:60px; text-align:center; padding:8px; border-radius:8px; border:1px solid #e2e8f0">
                        <button class="btn-ghost" id="qtyPlus">+</button>
                        <div style="margin-left:8px; color:#64748b; font-size:13px">Stok: <span id="checkoutStock">${current.stock}</span></div>
                    </div>
                </div>
            </div>
        `;

        // wire events
        const qtyMinus = document.getElementById('qtyMinus');
        const qtyPlus = document.getElementById('qtyPlus');
        const qtyInput = document.getElementById('qtyInput');
        qtyMinus.addEventListener('click', () => { setQty(current.qty - 1); });
        qtyPlus.addEventListener('click', () => { setQty(current.qty + 1); });
        qtyInput.addEventListener('change', () => { setQty(Number(qtyInput.value || 1)); });

        updateSummary();
    }

    function setQty(n){
        const safe = Math.max(1, Math.min(Number(n||1), Number(current.stock||1)));
        current.qty = safe;
        const qtyInput = document.getElementById('qtyInput');
        if (qtyInput) qtyInput.value = safe;
        updateSummary();
    }

    function updateSummary(){
        const total = Number(current.price || 0) * Number(current.qty || 1);
        orderSummary.innerHTML = `
            <div class="summary-row"><span>${(current.name||'Produk').replace(/</g,'&lt;')}</span><strong>Rp ${formatCurrency(total)}</strong></div>
            <div class="summary-row"><span>Jumlah</span><span>${current.qty}</span></div>
            <div class="summary-row"><span>Harga satuan</span><span>Rp ${formatCurrency(current.price)}</span></div>
        `;
    }

    placeOrderBtn.addEventListener('click', async () => {
        const name = (buyerName.value || '').trim();
        const wa = (buyerWhatsapp.value || '').trim();
        const email = (buyerEmail.value || '').trim();
        const pay = (paymentMethod.value || '').trim();

        if (!name || !wa || !pay){ alert('Mohon isi nama, WhatsApp, dan metode pembayaran'); return; }
        if (!/^(\+62|62|0)[0-9]{9,12}$/.test(wa)){ alert('Format WhatsApp tidak valid'); return; }
        if (current.qty > Number(current.stock || 0)){ alert('Jumlah melebihi stok'); return; }

        try {
            const authToken = localStorage.getItem('authToken');
            if (pay.toLowerCase().includes('saldo') && !authToken){ alert('Pembayaran saldo membutuhkan login'); return; }

            const headers = { 'Content-Type':'application/json' };
            if (authToken) headers.Authorization = `Bearer ${authToken}`;

            const response = await fetch('/api/orders',{ method:'POST', headers, body: JSON.stringify({
                customer_name: name,
                customer_whatsapp: wa,
                customer_email: email,
                product_id: current.id,
                quantity: current.qty,
                payment_method: pay
            }) });

            const data = await response.json();
            if (!data.success){ alert('Gagal membuat pesanan'); return; }

            const orderId = data.orderId;
            const invoiceCode = data.invoiceCode || orderId;
            const totalPrice = data.totalPrice;

            if (pay === 'QRIS'){
                window.location.href = `/payment/qris/${orderId}?code=${encodeURIComponent(invoiceCode)}`;
                return;
            }

            if (pay.toLowerCase().includes('saldo')) {
                alert(`Pembayaran saldo berhasil!\nInvoice: ${invoiceCode}`);
                // Jika pengguna login, arahkan ke halaman 'Akun Saya' (auth required)
                // Jika tidak login, coba arahkan menggunakan email jika tersedia
                const authToken = localStorage.getItem('authToken');
                const base = 'https://web.premiumking.cloud/my-accounts';
                if (authToken) {
                    window.location.replace(base);
                } else if (email) {
                    window.location.replace(base + '?email=' + encodeURIComponent(email));
                } else {
                    // fallback to payment status page on same host
                    window.location.replace('/payment/status/' + encodeURIComponent(orderId));
                }
                return;
                return;
            }

            // Build whatsapp message for admin and open it
            const adminWa = window.CONFIG?.whatsappNumber || '6281366815408';
            const message = `Halo! Saya ingin membeli ${current.name}\n\nOrder ID: ${orderId}\nTotal: Rp ${formatCurrency(totalPrice)}\nMetode Pembayaran: ${pay}\n\nAtas nama: ${name}`;
            window.open(`https://wa.me/${adminWa}?text=` + encodeURIComponent(message), '_blank');
            alert(`Order berhasil dibuat!\nOrder ID: ${orderId}\n\nAnda akan diarahkan ke halaman status pembayaran.`);
            setTimeout(()=>{ window.location.href = `/payment/status/${orderId}`; }, 900);

        } catch (err){ console.error('placeOrder error', err); alert('Terjadi kesalahan saat membuat pesanan'); }
    });

    // initialize
    loadProduct();
})();
