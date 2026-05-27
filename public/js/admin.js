let adminToken = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function uploadProductImageFile(file, targetInputId, statusElId) {
    if (!file) return;
    if (!adminToken) {
        alert('Silakan login admin terlebih dahulu.');
        return;
    }

    const statusEl = statusElId ? document.getElementById(statusElId) : null;
    if (statusEl) {
        statusEl.classList.remove('is-uploading', 'is-error', 'is-success');
        statusEl.classList.add('is-uploading');
        statusEl.textContent = '⏳ Uploading...';
    }

    const formData = new FormData();
    formData.append('image', file);

    try {
        const response = await fetch('/api/admin/upload/product-image', {
            method: 'POST',
            headers: {
                'x-admin-key': adminToken
            },
            body: formData
        });

        const data = await response.json();
        if (!response.ok) {
            if (statusEl) {
                statusEl.classList.remove('is-uploading', 'is-error', 'is-success');
                statusEl.classList.add('is-error');
                statusEl.textContent = `✗ ${data.error || 'Upload gagal'}`;
            }
            return;
        }

        const input = document.getElementById(targetInputId);
        if (input) input.value = data.path;

        if (statusEl) {
            statusEl.classList.remove('is-uploading', 'is-error', 'is-success');
            statusEl.classList.add('is-success');
            statusEl.textContent = '✓ Upload berhasil';
        }
    } catch (e) {
        if (statusEl) {
            statusEl.classList.remove('is-uploading', 'is-error', 'is-success');
            statusEl.classList.add('is-error');
            statusEl.textContent = `✗ ${e.message}`;
        }
    }
}

function setupProductImageUpload(dropId, fileInputId, targetInputId, statusElId) {
    const dropEl = document.getElementById(dropId);
    const fileEl = document.getElementById(fileInputId);
    if (!dropEl || !fileEl) return;

    fileEl.addEventListener('change', () => {
        const file = fileEl.files && fileEl.files[0];
        uploadProductImageFile(file, targetInputId, statusElId);
    });

    const setDragUI = (active) => {
        dropEl.classList.toggle('dragover', !!active);
    };

    dropEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        setDragUI(true);
    });
    dropEl.addEventListener('dragleave', () => setDragUI(false));
    dropEl.addEventListener('drop', (e) => {
        e.preventDefault();
        setDragUI(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) uploadProductImageFile(file, targetInputId, statusElId);
    });
}

// Check if admin is logged in
window.addEventListener('DOMContentLoaded', () => {
    adminToken = localStorage.getItem('adminToken');
    if (!adminToken) {
        showLoginPage();
    } else {
        showTab('dashboard');
        loadDashboard();
    }

    // Product image upload (file picker + drag/drop)
    setupProductImageUpload('newProductImageDrop', 'newProductImageFile', 'newProductImage', 'newProductImageStatus');
    setupProductImageUpload('editProductImageDrop', 'editProductImageFile', 'editProductImage', 'editProductImageStatus');
});

// Admin Login
async function adminLogin() {
    const username = document.getElementById('adminUsername').value.trim();
    const password = document.getElementById('adminPassword').value.trim();

    if (!username || !password) {
        alert('Mohon isi username dan password!');
        return;
    }

    const loginBtn = document.querySelector('.btn-primary');
    const originalText = loginBtn.textContent;
    loginBtn.textContent = 'Loading...';
    loginBtn.disabled = true;

    try {
        const response = await fetch('/api/admin/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username, password })
        });

        const data = await response.json();

        if (data.success) {
            adminToken = data.token;
            localStorage.setItem('adminToken', adminToken);
            console.log('Login successful!');
            showTab('dashboard');
            loadDashboard();
        } else {
            alert('Username atau password salah!');
            loginBtn.textContent = originalText;
            loginBtn.disabled = false;
        }
    } catch (error) {
        console.error('Login error:', error);
        alert('Terjadi kesalahan saat login: ' + error.message);
        loginBtn.textContent = originalText;
        loginBtn.disabled = false;
    }
}

// Logout
function logout() {
    localStorage.removeItem('adminToken');
    adminToken = null;
    console.log('Logout successful');
    
    // Reset all form fields
    document.getElementById('adminUsername').value = '';
    document.getElementById('adminPassword').value = '';
    
    // Reset active nav item
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    document.querySelector('.nav-item').classList.add('active');
    
    showLoginPage();
}

// Show login page
function showLoginPage() {
    document.getElementById('loginPage').style.display = 'block';
    document.getElementById('dashboard').style.display = 'none';
    document.getElementById('accounts').style.display = 'none';
    document.getElementById('orders').style.display = 'none';
    document.getElementById('deposits').style.display = 'none';
    document.getElementById('balance').style.display = 'none';
    document.getElementById('products').style.display = 'none';
}

// Show tab
function showTab(tabName) {
    if (!adminToken && tabName !== 'login') {
        showLoginPage();
        return;
    }

    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('dashboard').style.display = 'none';
    document.getElementById('accounts').style.display = 'none';
    document.getElementById('orders').style.display = 'none';
    document.getElementById('deposits').style.display = 'none';
    document.getElementById('balance').style.display = 'none';
    document.getElementById('products').style.display = 'none';

    document.getElementById(tabName).style.display = 'block';

    if (tabName === 'dashboard') {
        loadDashboard();
    } else if (tabName === 'accounts') {
        loadAccountsTab();
    } else if (tabName === 'orders') {
        loadOrders();
    } else if (tabName === 'deposits') {
        loadDeposits();
    } else if (tabName === 'balance') {
        // no preload needed
    } else if (tabName === 'products') {
        loadProducts();
    }
}

async function sendBalanceToUser() {
    if (!adminToken) return;

    const username = document.getElementById('balanceUsername').value.trim();
    const amountValue = document.getElementById('balanceAmount').value.trim();
    const notes = document.getElementById('balanceNotes').value.trim();
    const messageEl = document.getElementById('balanceMessage');

    messageEl.textContent = '';

    const amount = Number(amountValue);
    if (!username || !Number.isFinite(amount) || amount <= 0) {
        messageEl.textContent = 'Username dan jumlah saldo wajib diisi.';
        messageEl.style.color = '#ef4444';
        return;
    }

    try {
        const response = await fetch('/api/admin/balance/transfer', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify({ username, amount, notes })
        });

        const contentType = response.headers.get('content-type') || '';
        const rawText = await response.text();
        let data = null;

        if (contentType.includes('application/json')) {
            try {
                data = JSON.parse(rawText || '{}');
            } catch (parseError) {
                data = null;
            }
        }

        if (!response.ok) {
            const fallbackMessage = data && data.error
                ? data.error
                : 'Gagal mengirim saldo. Pastikan server berjalan dan endpoint tersedia.';
            messageEl.textContent = fallbackMessage;
            messageEl.style.color = '#ef4444';
            return;
        }

        if (!data) {
            messageEl.textContent = 'Respon server tidak valid. Coba reload halaman admin.';
            messageEl.style.color = '#ef4444';
            return;
        }

        messageEl.textContent = `✓ Saldo Rp ${formatCurrency(amount)} berhasil dikirim ke ${data.username}`;
        messageEl.style.color = '#10b981';
        document.getElementById('balanceAmount').value = '';
        document.getElementById('balanceNotes').value = '';
    } catch (error) {
        messageEl.textContent = `Error: ${error.message}`;
        messageEl.style.color = '#ef4444';
    }
}

// Load deposits (admin)
async function loadDeposits() {
    const tbody = document.getElementById('depositsTableBody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="8">Loading...</td></tr>';

    try {
        const response = await fetch('/api/admin/deposits', {
            headers: {
                'x-admin-key': adminToken
            }
        });

        const deposits = await response.json();
        if (!response.ok) {
            tbody.innerHTML = `<tr><td colspan="8">${(deposits && deposits.error) ? deposits.error : 'Gagal memuat deposit'}</td></tr>`;
            return;
        }

        if (!Array.isArray(deposits) || deposits.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8">Belum ada request deposit</td></tr>';
            return;
        }

        const rows = deposits.map(d => {
            const status = (d.status || 'pending').toString();
            const statusLower = status.toLowerCase();
            const userLabel = (d.user_email || d.user_username || d.user_id || '-');
            const created = d.created_at ? new Date(d.created_at).toLocaleString('id-ID') : '-';

            const actionHtml = statusLower === 'pending'
                ? `<span style="color:#92400e; font-size: 13px;">Menunggu konfirmasi otomatis</span>`
                : `<span style="color:#6b7280; font-size: 13px;">-</span>`;

            return `
                <tr>
                    <td>${d.id}</td>
                    <td>${escapeHtml(String(userLabel))}</td>
                    <td><code>${escapeHtml(String(d.reference_code || '-'))}</code></td>
                    <td>${escapeHtml(String(d.payment_method || '-'))}</td>
                    <td>Rp ${formatCurrency(d.amount || 0)}</td>
                    <td><span class="status-badge status-${escapeHtml(statusLower)}">${escapeHtml(status)}</span></td>
                    <td>${escapeHtml(created)}</td>
                    <td>${actionHtml}</td>
                </tr>
            `;
        }).join('');

        tbody.innerHTML = rows;
    } catch (e) {
        console.error('Error loading deposits:', e);
        tbody.innerHTML = '<tr><td colspan="8">Error memuat deposit</td></tr>';
    }
}

async function confirmDeposit(depositId) {
    if (!depositId) return;
    if (!adminToken) return;

    const notes = prompt('Catatan (opsional):', '');
    if (notes === null) return; // cancelled

    try {
        const response = await fetch(`/api/admin/deposits/${depositId}/confirm`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify({ notes: notes || '' })
        });

        const data = await response.json();
        if (!response.ok) {
            alert(data.error || 'Gagal konfirmasi deposit');
            return;
        }

        alert(`✓ Deposit dikonfirmasi. Amount: Rp ${formatCurrency(data.amount || 0)}`);
        loadDeposits();
    } catch (e) {
        console.error('Error confirming deposit:', e);
        alert('Terjadi error saat konfirmasi deposit');
    }
}

// Mark nav item as active
function markActive(event) {
    if (!event || !event.target) return;
    
    // Remove active from all nav items
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    
    // Add active to clicked item
    const button = event.target.closest('.nav-item');
    if (button) {
        button.classList.add('active');
    }
}

// Go back to admin dashboard (used by "Kembali" buttons)
function goToDashboard() {
    showTab('dashboard');
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    const dashboardBtn = document.querySelector('.nav-item[data-tab="dashboard"]');
    if (dashboardBtn) dashboardBtn.classList.add('active');
}

// Load dashboard data
async function loadDashboard() {
    try {
        const response = await fetch('/api/admin/dashboard', {
            headers: {
                'x-admin-key': adminToken
            }
        });

        const data = await response.json();

        document.getElementById('totalOrders').textContent = data.stats.total_orders || 0;
        document.getElementById('totalRevenue').textContent = `Rp ${formatCurrency(data.stats.total_revenue || 0)}`;
        document.getElementById('pendingOrders').textContent = data.pending_orders.length;

        // Display recent orders (Pesanan Terbaru) while keeping pending count separate
        const pendingList = document.getElementById('pendingOrdersList');
        pendingList.innerHTML = '';

        const recent = Array.isArray(data.recent_orders) ? data.recent_orders : (Array.isArray(data.pending_orders) ? data.pending_orders : []);

        if (recent.length === 0) {
            pendingList.innerHTML = '<p style="color: var(--text);">Tidak ada pesanan terbaru</p>';
        } else {
            recent.forEach(order => {
                const orderDiv = document.createElement('div');
                orderDiv.style.cssText = 'background: white; padding: 15px; border-radius: 8px; margin-bottom: 10px; border-left: 4px solid var(--primary);';
                orderDiv.innerHTML = `
                    <strong>${order.customer_name}</strong> - ${order.product_name}<br>
                    <small>Order ID: ${order.id}</small><br>
                    <small>Rp ${formatCurrency(order.total_price)} | ${order.payment_method}</small><br>
                    <small>Status: <span class="status-badge status-${(order.payment_status||'').toLowerCase()}">${order.payment_status || ''}</span></small>
                `;
                pendingList.appendChild(orderDiv);
            });
        }
    } catch (error) {
        console.error('Error loading dashboard:', error);
    }
}

// Load orders
async function loadOrders() {
    try {
        const response = await fetch('/api/admin/orders', {
            headers: {
                'x-admin-key': adminToken
            }
        });

        const orders = await response.json();
        const tbody = document.getElementById('ordersTableBody');
        tbody.innerHTML = '';

        if (orders.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7">Tidak ada pesanan</td></tr>';
        } else {
            orders.forEach(order => {
                const row = tbody.insertRow();
                row.innerHTML = `
                    <td>${order.id}</td>
                    <td>${order.customer_name}</td>
                    <td>${order.product_name}</td>
                    <td>Rp ${formatCurrency(order.total_price)}</td>
                    <td><span class="status-badge status-${order.payment_status.toLowerCase()}">${order.payment_status}</span></td>
                    <td>
                        <div class="order-actions">
                            <select onchange="updateOrderStatus('${order.id}', this.value, 'order_status')">
                                <option value="">Pilih...</option>
                                <option value="pending">Pending</option>
                                <option value="completed">Completed</option>
                                <option value="failed">Failed</option>
                            </select>
                        </div>
                    </td>
                    <td>
                        <div class="order-actions">
                            <select onchange="updateOrderStatus('${order.id}', this.value, 'payment_status')">
                                <option value="">Pilih...</option>
                                <option value="pending">Pending</option>
                                <option value="verified">Verified</option>
                                <option value="failed">Failed</option>
                            </select>
                        </div>
                    </td>
                `;
            });
        }
    } catch (error) {
        console.error('Error loading orders:', error);
    }
}

// Update order status
async function updateOrderStatus(orderId, status, statusType) {
    if (!status) return;

    try {
        const body = {};
        body[statusType] = status;

        const response = await fetch(`/api/admin/orders/${orderId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify(body)
        });

        const data = await response.json();

        if (data.success) {
            alert('Status pesanan berhasil diperbarui!');
            loadOrders();
        }
    } catch (error) {
        console.error('Error updating order:', error);
        alert('Gagal memperbarui status pesanan');
    }
}

// Load products
async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        const tbody = document.getElementById('productsTableBody');
        tbody.innerHTML = '';

        if (products.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7">Tidak ada produk</td></tr>';
        } else {
            products.forEach(product => {
                const row = tbody.insertRow();
                row.innerHTML = `
                    <td>${product.name}</td>
                    <td>${escapeHtml(product.category || 'Produk Digital')}</td>
                    <td>Rp ${formatCurrency(product.price)}</td>
                    <td id="stock-${product.id}">${product.stock}</td>
                    <td>${product.sold}</td>
                    <td>${product.stock > 0 ? '<span style="color: green;">Tersedia</span>' : '<span style="color: red;">Habis</span>'}</td>
                    <td>
                        <button class="btn btn-primary" onclick="editProduct(${product.id})" style="font-size: 12px;">Edit</button>
                        <button class="btn btn-danger" onclick="deleteProduct(${product.id})" style="font-size: 12px; background-color: var(--danger); color: white; margin-left: 5px;">Delete</button>
                    </td>
                `;
            });
        }
    } catch (error) {
        console.error('Error loading products:', error);
    }
}

// Show add product form
function showAddProductForm() {
    document.getElementById('addProductForm').style.display = 'block';
}

// Hide add product form
function hideAddProductForm() {
    document.getElementById('addProductForm').style.display = 'none';
    document.getElementById('newProductName').value = '';
    document.getElementById('newProductImage').value = '';
    const newFileEl = document.getElementById('newProductImageFile');
    if (newFileEl) newFileEl.value = '';
    const newStatusEl = document.getElementById('newProductImageStatus');
    if (newStatusEl) {
        newStatusEl.textContent = '';
        newStatusEl.classList.remove('is-uploading', 'is-error', 'is-success');
    }
    document.getElementById('newProductDesc').value = '';
    document.getElementById('newProductCategory').value = 'Produk Digital';
    document.getElementById('newProductPrice').value = '';
    document.getElementById('newProductStock').value = '999';
}

// Edit product
async function editProduct(productId) {
    try {
        const response = await fetch(`/api/products/${productId}?_=${Date.now()}`, {
            cache: 'no-store'
        });
        const product = await response.json();

        document.getElementById('editProductId').value = product.id;
        document.getElementById('editProductName').value = product.name;
        document.getElementById('editProductImage').value = product.image || '';
        document.getElementById('editProductDesc').value = product.description || '';
        document.getElementById('editProductCategory').value = product.category || 'Produk Digital';
        document.getElementById('editProductPrice').value = product.price;
        document.getElementById('editProductStock').value = product.stock;
            // populate sold count if available
            const soldEl = document.getElementById('editProductSold');
            if (soldEl) soldEl.value = (product.sold || 0);

        document.getElementById('editProductForm').style.display = 'block';
    } catch (error) {
        console.error('Error loading product:', error);
        alert('Gagal memuat data produk');
    }
}

// Hide edit product form
function hideEditProductForm() {
    document.getElementById('editProductForm').style.display = 'none';
    document.getElementById('editProductId').value = '';
    document.getElementById('editProductName').value = '';
    document.getElementById('editProductImage').value = '';
    const editFileEl = document.getElementById('editProductImageFile');
    if (editFileEl) editFileEl.value = '';
    const editStatusEl = document.getElementById('editProductImageStatus');
    if (editStatusEl) {
        editStatusEl.textContent = '';
        editStatusEl.classList.remove('is-uploading', 'is-error', 'is-success');
    }
    document.getElementById('editProductDesc').value = '';
    document.getElementById('editProductCategory').value = 'Produk Digital';
    document.getElementById('editProductPrice').value = '';
    document.getElementById('editProductStock').value = '999';
}

// Save edited product
async function saveEditProduct() {
    const productId = document.getElementById('editProductId').value;
    const name = document.getElementById('editProductName').value;
    const image = document.getElementById('editProductImage').value.trim();
    const description = document.getElementById('editProductDesc').value;
    const category = document.getElementById('editProductCategory').value;
    const price = document.getElementById('editProductPrice').value;
    const stock = document.getElementById('editProductStock').value;
    const sold = document.getElementById('editProductSold') ? Number(document.getElementById('editProductSold').value) : undefined;

    if (!name || !price) {
        alert('Mohon isi nama dan harga produk!');
        return;
    }

    try {
        const response = await fetch(`/api/admin/products/${productId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify({
                name,
                image,
                description,
                category,
                productCategory: category,
                editProductCategory: category,
                newProductCategory: category,
                price: parseInt(price),
                stock: parseInt(stock),
                sold: Number.isFinite(sold) ? parseInt(sold) : undefined
            })
        });

        const data = await response.json();
        console.log('DEBUG PUT /api/admin/products response:', data);
        if (!response.ok) {
            alert((data && data.error) ? data.error : 'Gagal mengupdate produk');
            return;
        }

        if (data.success) {
            const updated = data.product || null;
            if (updated) {
                alert(`✓ Produk berhasil diupdate. Terjual sekarang: ${updated.sold}`);
            } else {
                alert('✓ Produk berhasil diupdate!');
            }
            hideEditProductForm();
            loadProducts();
        } else {
            alert('Gagal mengupdate produk');
        }
    } catch (error) {
        console.error('Error updating product:', error);
        alert('Gagal mengupdate produk: ' + error.message);
    }
}

// Add product
async function addProduct() {
    const name = document.getElementById('newProductName').value;
    const image = document.getElementById('newProductImage').value.trim();
    const description = document.getElementById('newProductDesc').value;
    const category = document.getElementById('newProductCategory').value;
    const price = document.getElementById('newProductPrice').value;
    const stock = document.getElementById('newProductStock').value;

    if (!name || !price) {
        alert('Mohon isi nama dan harga produk!');
        return;
    }

    console.log('DEBUG addProduct:', { name, category, price, stock });

    try {
        const body = {
            name,
            image,
            description,
            category,
            productCategory: category,
            editProductCategory: category,
            newProductCategory: category,
            price: parseInt(price),
            stock: parseInt(stock)
        };
        console.log('DEBUG body:', JSON.stringify(body, null, 2));

        const response = await fetch('/api/admin/products', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify(body)
        });

        const data = await response.json();

        if (data.success) {
            alert('Produk berhasil ditambahkan!');
            hideAddProductForm();
            loadProducts();
        }
    } catch (error) {
        console.error('Error adding product:', error);
        alert('Gagal menambahkan produk');
    }
}

// Delete product
async function deleteProduct(productId) {
    if (!confirm('Apakah Anda yakin ingin menghapus produk ini?')) return;

    try {
        const response = await fetch(`/api/admin/products/${productId}`, {
            method: 'DELETE',
            headers: {
                'x-admin-key': adminToken
            }
        });

        const data = await response.json();

        if (data.success) {
            alert('Produk berhasil dihapus!');
            loadProducts();
        }
    } catch (error) {
        console.error('Error deleting product:', error);
        alert('Gagal menghapus produk');
    }
}

// Format currency
function formatCurrency(value) {
    return new Intl.NumberFormat('id-ID').format(value);
}

// ===== ACCOUNT MANAGEMENT FUNCTIONS =====

// Load products into account form
async function loadAccountProducts() {
    try {
        const response = await fetch(`/api/products?_=${Date.now()}`, {
            cache: 'no-store'
        });
        const products = await response.json();
        
        const select = document.getElementById('accountProductSelect');
        const options = '<option value="">-- Pilih Produk --</option>';
        
        let optionsHTML = options;
        products.forEach(product => {
            optionsHTML += `<option value="${product.id}" data-name="${product.name}">${product.name}</option>`;
        });
        
        select.innerHTML = optionsHTML;
    } catch (error) {
        console.error('Error loading products:', error);
    }
}

// Update account form visibility
function updateAccountForm() {
    const productId = document.getElementById('accountProductSelect').value;
    const form = document.getElementById('accountForm');
    const list = document.getElementById('accountsList');
    
    if (productId) {
        form.style.display = 'block';
        loadAccountsList(productId);
    } else {
        form.style.display = 'none';
        list.innerHTML = '<p style="color: #999; text-align: center;">Pilih produk untuk melihat akun</p>';
    }
}

// Load accounts for selected product
async function loadAccountsList(productId) {
    try {
        const response = await fetch(`/api/admin/products/${productId}/accounts`, {
            method: 'GET',
            headers: {
                'x-admin-key': adminToken
            }
        });

        if (!response.ok) {
            throw new Error('Failed to load accounts');
        }

        const accounts = await response.json();
        const list = document.getElementById('accountsList');

        if (accounts.length === 0) {
            list.innerHTML = '<p style="color: #999; text-align: center;">Belum ada akun untuk produk ini</p>';
            return;
        }

        let html = `
            <div style="overflow-x: auto;">
                <table style="width: 100%; font-size: 13px;">
                    <thead>
                        <tr style="background: #f3f4f6; border-bottom: 2px solid #e5e7eb;">
                            <th style="padding: 10px; text-align: left;">Username</th>
                            <th style="padding: 10px; text-align: left;">Email</th>
                            <th style="padding: 10px; text-align: left;">Status</th>
                            <th style="padding: 10px; text-align: left;">Ditambahkan</th>
                            <th style="padding: 10px; text-align: center;">Aksi</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        accounts.forEach(account => {
            const statusBadge = account.status === 'available' 
                ? '<span style="background: #d1fae5; color: #065f46; padding: 3px 8px; border-radius: 4px; font-size: 11px;">✓ Tersedia</span>'
                : '<span style="background: #fee2e2; color: #991b1b; padding: 3px 8px; border-radius: 4px; font-size: 11px;">✗ Digunakan</span>';
            
            const createdDate = new Date(account.created_at).toLocaleDateString('id-ID');

            html += `
                <tr style="border-bottom: 1px solid #e5e7eb;">
                    <td style="padding: 10px;">${account.username}</td>
                    <td style="padding: 10px;">${account.email || '-'}</td>
                    <td style="padding: 10px;">${statusBadge}</td>
                    <td style="padding: 10px;">${createdDate}</td>
                    <td style="padding: 10px; text-align: center;">
                        <button onclick="deleteAccount(${account.id}, ${productId})" style="background: #fee2e2; color: #991b1b; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">🗑️ Hapus</button>
                    </td>
                </tr>
            `;
        });

        html += '</tbody></table></div>';
        list.innerHTML = html;

    } catch (error) {
        console.error('Error loading accounts:', error);
        document.getElementById('accountsList').innerHTML = '<p style="color: #dc2626;">Error memuat akun</p>';
    }
}

// Add multiple accounts
async function addMultipleAccounts() {
    const productId = document.getElementById('accountProductSelect').value;
    const textarea = document.getElementById('accountsTextarea');
    const status = document.getElementById('accountFormStatus');
    
    if (!productId) {
        alert('Silakan pilih produk terlebih dahulu!');
        return;
    }

    const lines = textarea.value.trim().split('\n').filter(line => line.trim());
    
    if (lines.length === 0) {
        alert('Silakan masukkan data akun!');
        return;
    }

    const accounts = [];
    
    // Parse input format: email:password (password may include ':')
    for (let line of lines) {
        const separatorIndex = line.indexOf(':');
        if (separatorIndex <= 0) {
            alert(`Baris tidak valid: "${line}"\nFormat: email:password`);
            return;
        }

        const rawEmail = line.slice(0, separatorIndex).trim();
        const rawPassword = line.slice(separatorIndex + 1).trim();

        if (!rawEmail || !rawPassword) {
            alert(`Baris tidak valid: "${line}"\nFormat: email:password`);
            return;
        }

        accounts.push({
            username: rawEmail,
            password: rawPassword,
            email: '',
            extra_info: ''
        });
    }

    status.textContent = '⏳ Mengganti stok tersedia...';
    status.style.color = '#1f2937';

    try {
        const response = await fetch(`/api/admin/products/${productId}/accounts`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-key': adminToken
            },
            body: JSON.stringify({ accounts })
        });

        const data = await response.json();

        if (response.ok) {
            status.textContent = `✓ ${data.inserted} akun berhasil ditambahkan!`;
            status.style.color = '#10b981';
            textarea.value = '';
            
            // Reload accounts list
            setTimeout(() => {
                loadAccountsList(productId);
                // Refresh product table stock if admin opens Products tab later
                loadProducts();
                setTimeout(() => {
                    status.textContent = '';
                }, 3000);
            }, 500);
        } else {
            status.textContent = `✗ Error: ${data.error}`;
            status.style.color = '#dc2626';
        }
    } catch (error) {
        console.error('Error adding accounts:', error);
        status.textContent = '✗ Gagal menambahkan akun';
        status.style.color = '#dc2626';
    }
}

// Delete single account
async function deleteAccount(accountId, productId) {
    if (!confirm('Apakah Anda yakin ingin menghapus akun ini?')) return;

    try {
        const response = await fetch(`/api/admin/accounts/${accountId}`, {
            method: 'DELETE',
            headers: {
                'x-admin-key': adminToken
            }
        });

        if (response.ok) {
            alert('Akun berhasil dihapus!');
            loadAccountsList(productId);
            loadProducts();
        } else {
            alert('Gagal menghapus akun');
        }
    } catch (error) {
        console.error('Error deleting account:', error);
        alert('Gagal menghapus akun');
    }
}

// Load products when accounts tab is shown
function loadAccountsTab() {
    loadAccountProducts();
}

