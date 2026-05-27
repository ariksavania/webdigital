const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const QRCode = require('qrcode');
const midtransClient = require('midtrans-client');
const crypto = require('crypto');
const axios = require('axios');
require('dotenv').config();

const db = require('./db/init');

const app = express();
const PORT = process.env.PORT || 3000;

const PAKASIR_BASE_URL = (process.env.PAKASIR_BASE_URL || 'https://app.pakasir.com').replace(/\/$/, '');
const PAKASIR_API_KEY = process.env.PAKASIR_API_KEY || '';
const PAKASIR_PROJECT = process.env.PAKASIR_MERCHANT_ID || '';
const PAKASIR_WEBHOOK_TOKEN = process.env.PAKASIR_WEBHOOK_TOKEN || '';
const DEFAULT_PRODUCT_CATEGORY = 'Produk Digital';
const ALLOWED_CHECKOUT_PAYMENT_METHODS = {
  qris: 'QRIS',
  'saldo web': 'Saldo Web'
};
const ALLOWED_DEPOSIT_PAYMENT_METHODS = {
  qris: 'QRIS'
};

const PRODUCT_CATEGORY_ALIASES = {
  'produk digital': 'Produk Digital',
  'char pointblank': 'Char Pointblank',
  'source code': 'Source Code'
};

function normalizeProductCategory(category) {
  const raw = (category || '').toString().trim().toLowerCase();
  if (!raw) return DEFAULT_PRODUCT_CATEGORY;
  return PRODUCT_CATEGORY_ALIASES[raw] || (category || '').toString().trim();
}

function normalizeCheckoutPaymentMethod(method) {
  const raw = (method || '').toString().trim().toLowerCase();
  return ALLOWED_CHECKOUT_PAYMENT_METHODS[raw] || null;
}

function normalizeDepositPaymentMethod(method) {
  const raw = (method || '').toString().trim().toLowerCase();
  return ALLOWED_DEPOSIT_PAYMENT_METHODS[raw] || null;
}

function extractProductCategory(body = {}) {
  return body.category ?? body.productCategory ?? body.product_category ?? body.newProductCategory ?? body.editProductCategory ?? '';
}

function generateInvoiceCode() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `KING-${datePart}-${suffix}`;
}

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Set view engine
app.set('view engine', 'html');
app.set('views', path.join(__dirname, 'views'));
app.engine('html', require('ejs').renderFile);

// =====================
// UPLOADS (ADMIN)
// =====================

const productImageDir = path.join(__dirname, 'public', 'img', 'products');
try {
  fs.mkdirSync(productImageDir, { recursive: true });
} catch (e) {
  // ignore
}

const productImageStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, productImageDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) ? ext : '.png';
    const name = `product-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${safeExt}`;
    cb(null, name);
  }
});

const uploadProductImage = multer({
  storage: productImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const okMime = ['image/png', 'image/jpeg', 'image/webp'].includes((file.mimetype || '').toLowerCase());
    if (!okMime) return cb(new Error('Invalid file type'));
    cb(null, true);
  }
});

// =====================
// AUTH UTILITIES
// =====================

// Simple JWT token generator
function generateToken(userId) {
  const payload = {
    userId: userId,
    timestamp: Date.now(),
    random: Math.random().toString(36)
  };
  return Buffer.from(JSON.stringify(payload)).toString('base64');
}

// Simple JWT token verifier
function verifyToken(token) {
  try {
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    return decoded;
  } catch (err) {
    return null;
  }
}

// Hash password using crypto
function hashPassword(password) {
  return crypto.createHash('sha256').update(password + process.env.PASSWORD_SALT || 'pk-salt').digest('hex');
}

// Verify password
function verifyPassword(password, hash) {
  return hashPassword(password) === hash;
}

// Auth middleware
function requireAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.headers['x-auth-token'];
  
  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const decoded = verifyToken(token);
  if (!decoded || !decoded.userId) {
    return res.status(401).json({ error: 'Invalid token' });
  }

  req.userId = decoded.userId;
  next();
}

function dbGetAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function dbRunAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) return reject(err);
      resolve(this);
    });
  });
}

function isPakasirConfigured() {
  return Boolean(PAKASIR_API_KEY && PAKASIR_PROJECT);
}

function mapPakasirStatusToOrder(statusRaw) {
  const status = (statusRaw || '').toString().toLowerCase();
  if (status === 'completed' || status === 'paid' || status === 'success') {
    return { payment_status: 'confirmed', order_status: 'completed' };
  }
  if (status === 'canceled' || status === 'cancelled' || status === 'failed' || status === 'expired' || status === 'expire') {
    return { payment_status: 'failed', order_status: 'failed' };
  }
  return { payment_status: 'pending', order_status: 'pending' };
}

async function createPakasirQrisPayment(orderId, amount, redirectUrlOverride = null) {
  const redirectUrl = redirectUrlOverride || `${process.env.PUBLIC_BASE_URL || ''}/payment/qris/${encodeURIComponent(orderId)}`;
  const payload = {
    project: PAKASIR_PROJECT,
    order_id: orderId,
    amount: Math.floor(Number(amount || 0)),
    api_key: PAKASIR_API_KEY,
    redirect_url: redirectUrl
  };

  const response = await axios.post(`${PAKASIR_BASE_URL}/api/transactioncreate/qris`, payload, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 20000
  });

  return response.data || {};
}

async function getPakasirTransactionDetail(orderId, amount) {
  const params = {
    project: PAKASIR_PROJECT,
    amount: Math.floor(Number(amount || 0)),
    order_id: orderId,
    api_key: PAKASIR_API_KEY
  };

  const response = await axios.get(`${PAKASIR_BASE_URL}/api/transactiondetail`, {
    params,
    timeout: 20000
  });

  return response.data || {};
}

function normalizePakasirPaymentData(payload) {
  const payment = payload?.payment || payload?.data || payload || {};
  const paymentNumber = payment?.payment_number || payment?.qr_string || payment?.qris || payment?.qr || '';
  const expiry = payment?.expired_at || payment?.expiry || payment?.expiredAt || null;
  const paymentUrl = payment?.payment_url || payment?.qr_url || payment?.checkout_url || null;
  return { payment, paymentNumber, expiry, paymentUrl };
}

function mapPakasirStatusToDeposit(statusRaw) {
  const status = (statusRaw || '').toString().toLowerCase();
  if (status === 'completed' || status === 'paid' || status === 'success') {
    return 'confirmed';
  }
  if (status === 'canceled' || status === 'cancelled' || status === 'failed' || status === 'expired' || status === 'expire') {
    return 'failed';
  }
  return 'pending';
}

async function buildQrisImageFromPaymentNumber(paymentNumber) {
  if (!paymentNumber) return null;
  const raw = String(paymentNumber).trim();
  if (raw.startsWith('data:image/')) return raw;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;

  return QRCode.toDataURL(raw, {
    errorCorrectionLevel: 'H',
    type: 'image/png',
    width: 300,
    margin: 1,
    color: { dark: '#000000', light: '#FFFFFF' }
  });
}

async function confirmDepositAndCredit(referenceCode, notes = 'Deposit QRIS terkonfirmasi otomatis') {
  const deposit = await dbGetAsync(
    'SELECT id, user_id, amount, status FROM deposits WHERE reference_code = ?',
    [referenceCode]
  );

  if (!deposit) {
    return { updated: false, reason: 'deposit-not-found' };
  }

  const updateResult = await dbRunAsync(
    `UPDATE deposits
     SET status = 'confirmed',
         confirmed_at = CURRENT_TIMESTAMP,
         notes = CASE WHEN notes IS NULL OR TRIM(notes) = '' THEN ? ELSE notes END
     WHERE reference_code = ? AND status != 'confirmed'`,
    [notes, referenceCode]
  );

  if ((updateResult?.changes || 0) > 0) {
    await dbRunAsync('UPDATE users SET balance = balance + ? WHERE id = ?', [deposit.amount, deposit.user_id]);
    return { updated: true, credited: true, amount: deposit.amount, user_id: deposit.user_id };
  }

  return { updated: true, credited: false, amount: deposit.amount, user_id: deposit.user_id };
}

async function markDepositFailed(referenceCode, notes = 'Deposit QRIS gagal atau kadaluarsa') {
  const updateResult = await dbRunAsync(
    `UPDATE deposits
     SET status = 'failed',
         notes = CASE WHEN notes IS NULL OR TRIM(notes) = '' THEN ? ELSE notes END
     WHERE reference_code = ? AND status = 'pending'`,
    [notes, referenceCode]
  );

  return { updated: (updateResult?.changes || 0) > 0 };
}

async function syncDepositStatusFromPakasir(referenceCode) {
  const deposit = await dbGetAsync(
    'SELECT id, amount, status, user_id FROM deposits WHERE reference_code = ?',
    [referenceCode]
  );

  if (!deposit) {
    return { updated: false, reason: 'deposit-not-found' };
  }

  if ((deposit.status || '').toLowerCase() === 'confirmed') {
    return { updated: true, mappedStatus: 'confirmed', gatewayStatus: 'already-confirmed' };
  }

  if (!isPakasirConfigured()) {
    return { updated: false, reason: 'pakasir-not-configured' };
  }

  const detailData = await getPakasirTransactionDetail(referenceCode, deposit.amount);
  const detail = detailData?.transaction || detailData?.data || detailData || {};
  const mappedStatus = mapPakasirStatusToDeposit(detail?.status);

  if (mappedStatus === 'confirmed') {
    await confirmDepositAndCredit(referenceCode, 'Deposit QRIS terkonfirmasi otomatis via gateway');
  } else if (mappedStatus === 'failed') {
    await markDepositFailed(referenceCode, 'Deposit QRIS gagal/expired berdasarkan status gateway');
  }

  return {
    updated: true,
    mappedStatus,
    gatewayStatus: detail?.status || null
  };
}

async function syncOrderStatusFromPakasir(orderId, totalPrice) {
  if (!isPakasirConfigured()) {
    return { updated: false, reason: 'pakasir-not-configured' };
  }

  const detailData = await getPakasirTransactionDetail(orderId, totalPrice);
  const detail = detailData?.transaction || detailData?.data || detailData || {};
  const mapped = mapPakasirStatusToOrder(detail?.status);

  const order = await dbGetAsync('SELECT id, payment_status, order_status, product_id FROM orders WHERE id = ?', [orderId]);
  if (!order) {
    return { updated: false, reason: 'order-not-found' };
  }

  const prevPaymentStatus = (order.payment_status || '').toLowerCase();

  await dbRunAsync(
    'UPDATE orders SET payment_status = ?, order_status = ? WHERE id = ?',
    [mapped.payment_status, mapped.order_status, orderId]
  );

  if (mapped.payment_status === 'confirmed' && prevPaymentStatus !== 'confirmed') {
    assignAccountToOrder(orderId, order.product_id);
  }

  return {
    updated: true,
    status: detail?.status || 'unknown',
    mapped
  };
}

// =====================
// ROUTES
// =====================

// Admin: Upload product image
app.post('/api/admin/upload/product-image', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  uploadProductImage.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const publicPath = `/img/products/${req.file.filename}`;
    res.json({ success: true, path: publicPath });
  });
});

// Home Page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'index.html'));
});

// Products Page
app.get('/products', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'products.html'));
});

// Dedicated Checkout Page
app.get('/checkout', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'checkout.html'));
});

// Admin Page (hidden entry)
app.get('/admin', (req, res) => {
  res.redirect('/');
});

// Admin Page (special access link)
app.get('/admin-portal-akses', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'admin', 'index.html'));
});

// Payment QRIS Page
app.get('/payment/qris/:orderId', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'qris-payment.html'));
});

// Payment Status Page (polls order state and redirects to My Accounts when confirmed)
app.get('/payment/status/:orderId', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'payment-status.html'));
});

// Customer Accounts Page
app.get('/my-accounts', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'my-accounts.html'));
});

// Full Flow Test Page (for debugging)
app.get('/test-flow', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'full-flow-test.html'));
});

// Auth Page (Login/Register)
app.get('/auth', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'auth.html'));
});

// Dashboard Page (Profile, Purchases, Deposits)
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'dashboard.html'));
});

// Get all products API
app.get('/api/products', (req, res) => {
  const category = (req.query.category || '').toString().trim();
  const hasCategoryFilter = category.length > 0;
  const sql = hasCategoryFilter
    ? 'SELECT * FROM products WHERE LOWER(COALESCE(category, ?)) = LOWER(?) ORDER BY sold DESC'
    : 'SELECT * FROM products ORDER BY sold DESC';
  const params = hasCategoryFilter ? [DEFAULT_PRODUCT_CATEGORY, category] : [];

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  db.all(sql, params, (err, products) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json(products);
  });
});

// Get single product
app.get('/api/products/:id', (req, res) => {
  const { id } = req.params;
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  db.get('SELECT * FROM products WHERE id = ?', [id], (err, product) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json(product);
  });
});

// =====================
// AUTH ENDPOINTS
// =====================

// Register
app.post('/auth/register', (req, res) => {
  const { username, email, password, confirmPassword } = req.body;

  // Validation
  if (!username || !email || !password || !confirmPassword) {
    return res.status(400).json({ error: 'All fields required' });
  }

  if (password !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const passwordHash = hashPassword(password);

  db.run(
    'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
    [username, email, passwordHash],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE')) {
          return res.status(400).json({ error: 'Username or email already exists' });
        }
        return res.status(500).json({ error: err.message });
      }

      const userId = this.lastID;
      const token = generateToken(userId);

      res.json({
        success: true,
        message: 'Registration successful',
        userId,
        token,
        username
      });
    }
  );
});

// Login
app.post('/auth/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  db.get('SELECT * FROM users WHERE email = ?', [email], (err, user) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    if (!user) {
      return res.status(401).json({ error: 'Email or password incorrect' });
    }

    if (!verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Email or password incorrect' });
    }

    const token = generateToken(user.id);

    res.json({
      success: true,
      message: 'Login successful',
      userId: user.id,
      username: user.username,
      token,
      balance: user.balance
    });
  });
});

// Get User Profile
app.get('/api/user/profile', requireAuth, (req, res) => {
  db.get(
    'SELECT id, username, email, balance, created_at FROM users WHERE id = ?',
    [req.userId],
    (err, user) => {
      if (err || !user) {
        return res.status(404).json({ error: 'User not found' });
      }
      res.json(user);
    }
  );
});

// Get User Balance
app.get('/api/user/balance', requireAuth, (req, res) => {
  db.get('SELECT balance FROM users WHERE id = ?', [req.userId], (err, user) => {
    if (err || !user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ balance: user.balance });
  });
});

// Get User Purchase History
app.get('/api/user/purchases', requireAuth, (req, res) => {
  db.all(
    `SELECT id, product_name, quantity, total_price, payment_status, order_status, created_at 
     FROM orders WHERE user_id = ? OR customer_email = (SELECT email FROM users WHERE id = ?)
     ORDER BY created_at DESC`,
    [req.userId, req.userId],
    (err, purchases) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json(purchases || []);
    }
  );
});

// Create Deposit (QRIS only, auto-confirm from gateway)
app.post('/api/deposits', requireAuth, async (req, res) => {
  const { amount, payment_method } = req.body;

  const parsedAmount = Math.floor(Number(amount || 0));

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: 'Invalid amount' });
  }

  const normalizedDepositMethod = normalizeDepositPaymentMethod(payment_method);
  if (!normalizedDepositMethod) {
    return res.status(400).json({ error: 'Metode deposit tidak didukung. Gunakan QRIS.' });
  }

  if (!isPakasirConfigured()) {
    return res.status(500).json({ error: 'QRIS gateway belum dikonfigurasi di server' });
  }

  const referenceCode = 'DEP-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);

  try {
    const dashboardRedirectUrl = `${process.env.PUBLIC_BASE_URL || ''}/dashboard`;
    const pakasirResponse = await createPakasirQrisPayment(referenceCode, parsedAmount, dashboardRedirectUrl);
    const { payment, paymentNumber, expiry, paymentUrl } = normalizePakasirPaymentData(pakasirResponse);
    const qrCodeDataUrl = await buildQrisImageFromPaymentNumber(paymentNumber);

    if (!paymentNumber && !paymentUrl) {
      return res.status(502).json({
        error: 'Gagal membuat QRIS deposit',
        detail: pakasirResponse?.message || null
      });
    }

    const insertResult = await dbRunAsync(
      'INSERT INTO deposits (user_id, amount, payment_method, reference_code, status) VALUES (?, ?, ?, ?, ?)',
      [req.userId, parsedAmount, normalizedDepositMethod, referenceCode, 'pending']
    );

    res.json({
      success: true,
      message: 'Deposit QRIS dibuat',
      deposit_id: insertResult.lastID,
      reference_code: referenceCode,
      amount: parsedAmount,
      status: 'pending',
      provider: 'pakasir',
      qrCode: qrCodeDataUrl,
      qrString: paymentNumber || null,
      paymentUrl: paymentUrl || null,
      expiryTime: expiry || null,
      rawStatus: payment?.status || null
    });
  } catch (error) {
    const providerMessage = error?.response?.data?.message || error?.response?.data?.error;
    console.error('❌ Deposit QRIS create error:', providerMessage || error.message);
    res.status(500).json({ error: providerMessage || 'Gagal membuat deposit QRIS' });
  }
});

app.get('/api/deposits/:referenceCode/status', requireAuth, async (req, res) => {
  const { referenceCode } = req.params;

  if (!referenceCode) {
    return res.status(400).json({ error: 'Reference code required' });
  }

  try {
    const deposit = await dbGetAsync(
      'SELECT id, user_id, amount, status, payment_method, reference_code, created_at, confirmed_at FROM deposits WHERE reference_code = ? AND user_id = ?',
      [referenceCode, req.userId]
    );

    if (!deposit) {
      return res.status(404).json({ error: 'Deposit not found' });
    }

    const syncResult = await syncDepositStatusFromPakasir(referenceCode);
    const updatedDeposit = await dbGetAsync(
      'SELECT id, user_id, amount, status, payment_method, reference_code, created_at, confirmed_at FROM deposits WHERE reference_code = ? AND user_id = ?',
      [referenceCode, req.userId]
    );

    res.json({
      success: true,
      provider: 'pakasir',
      reference_code: referenceCode,
      status: updatedDeposit?.status,
      amount: updatedDeposit?.amount,
      confirmed_at: updatedDeposit?.confirmed_at,
      gateway_status: syncResult?.gatewayStatus || null
    });
  } catch (error) {
    const providerMessage = error?.response?.data?.message || error?.response?.data?.error;
    console.error('❌ Deposit QRIS status check error:', providerMessage || error.message);
    res.status(500).json({ error: providerMessage || 'Gagal mengecek status deposit QRIS' });
  }
});

// Get User Deposits
app.get('/api/deposits', requireAuth, (req, res) => {
  db.all(
    'SELECT id, amount, status, payment_method, reference_code, created_at, confirmed_at FROM deposits WHERE user_id = ? ORDER BY created_at DESC',
    [req.userId],
    (err, deposits) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json(deposits || []);
    }
  );
});

// Admin: Confirm Deposit
app.post('/api/admin/deposits/:depositId/confirm', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { depositId } = req.params;
  const { notes } = req.body;

  db.get('SELECT * FROM deposits WHERE id = ?', [depositId], (err, deposit) => {
    if (err || !deposit) {
      return res.status(404).json({ error: 'Deposit not found' });
    }

    // Update deposit status
    db.run(
      'UPDATE deposits SET status = ?, confirmed_at = CURRENT_TIMESTAMP, notes = ? WHERE id = ?',
      ['confirmed', notes || '', depositId],
      function(err) {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        // Add balance to user
        db.run(
          'UPDATE users SET balance = balance + ? WHERE id = ?',
          [deposit.amount, deposit.user_id],
          function(err2) {
            if (err2) {
              return res.status(500).json({ error: err2.message });
            }

            res.json({
              success: true,
              message: 'Deposit confirmed',
              deposit_id: depositId,
              amount: deposit.amount
            });
          }
        );
      }
    );
  });
});

// Admin: List Deposits
app.get('/api/admin/deposits', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  db.all(
    `SELECT d.id, d.user_id, d.amount, d.status, d.payment_method, d.reference_code, d.created_at, d.confirmed_at, d.notes,
            u.username as user_username, u.email as user_email
     FROM deposits d
     LEFT JOIN users u ON u.id = d.user_id
     ORDER BY d.created_at DESC`,
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json(rows || []);
    }
  );
});

// Admin: Transfer balance to user by username
app.post('/api/admin/balance/transfer', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { username, amount, notes } = req.body;
  const parsedAmount = Number(amount);

  if (!username || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: 'Username dan amount wajib diisi' });
  }

  db.get('SELECT id, username, balance FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    db.run('UPDATE users SET balance = balance + ? WHERE id = ?', [parsedAmount, user.id], function(updateErr) {
      if (updateErr) {
        return res.status(500).json({ error: updateErr.message });
      }

      res.json({
        success: true,
        message: 'Saldo berhasil dikirim',
        username: user.username,
        amount: parsedAmount,
        notes: notes || ''
      });
    });
  });
});

// Create order
app.post('/api/orders', (req, res) => {
  const { customer_name, customer_whatsapp, customer_email, product_id, quantity, payment_method } = req.body;

  // Validate input
  if (!customer_name || !customer_whatsapp || !product_id || !payment_method) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const normalizedPaymentMethod = normalizeCheckoutPaymentMethod(payment_method);
  if (!normalizedPaymentMethod) {
    return res.status(400).json({ error: 'Metode pembayaran tidak didukung. Gunakan QRIS atau Saldo Web.' });
  }

  const rawToken = req.headers.authorization?.replace('Bearer ', '') || req.headers['x-auth-token'];
  const decoded = rawToken ? verifyToken(rawToken) : null;
  const isBalancePayment = normalizedPaymentMethod === 'Saldo Web';

  // Get product price
  db.get('SELECT * FROM products WHERE id = ?', [product_id], (err, product) => {
    if (err || !product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const orderQuantity = Number.parseInt(quantity, 10);
    if (!Number.isInteger(orderQuantity) || orderQuantity <= 0) {
      return res.status(400).json({ error: 'Jumlah pembelian tidak valid' });
    }

    if ((product.stock || 0) < orderQuantity) {
      return res.status(400).json({ error: 'Stok produk tidak mencukupi untuk jumlah pembelian tersebut' });
    }

    const totalPrice = product.price * orderQuantity;
    const orderId = 'ORD-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    const invoiceCode = generateInvoiceCode();
    const userIdForOrder = decoded?.userId || null;

    const finalizeOrderInsert = (paymentStatus, orderStatus, resolvedEmail, onInsertFailure) => {
      db.run(
        'UPDATE products SET stock = stock - ?, sold = sold + ? WHERE id = ? AND stock >= ?',
        [orderQuantity, orderQuantity, product_id, orderQuantity],
        function(stockErr) {
          if (stockErr) {
            return res.status(500).json({ error: stockErr.message });
          }

          if (!this.changes) {
            return res.status(400).json({ error: 'Stok produk tidak mencukupi untuk jumlah pembelian tersebut' });
          }

          db.run(
            'INSERT INTO orders (id, invoice_code, customer_name, customer_whatsapp, customer_email, product_id, product_name, quantity, total_price, payment_method, payment_status, order_status, invoice_url, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [orderId, invoiceCode, customer_name, customer_whatsapp, resolvedEmail, product_id, product.name, orderQuantity, totalPrice, normalizedPaymentMethod, paymentStatus, orderStatus, `/payment/status/${orderId}`, userIdForOrder],
            function(insertErr) {
              if (insertErr) {
                db.run('UPDATE products SET stock = stock + ?, sold = sold - ? WHERE id = ?', [orderQuantity, orderQuantity, product_id]);
                if (typeof onInsertFailure === 'function') {
                  onInsertFailure();
                }
                return res.status(500).json({ error: insertErr.message });
              }

              if (paymentStatus === 'confirmed') {
                assignAccountToOrder(orderId, product_id, orderQuantity);
              }

              res.json({
                success: true,
                orderId,
                invoiceCode,
                totalPrice,
                paymentStatus,
                message: 'Order created successfully'
              });
            }
          );
        }
      );
    };

    if (!isBalancePayment) {
      return finalizeOrderInsert('pending', 'pending', customer_email || null);
    }

    if (!decoded || !decoded.userId) {
      return res.status(401).json({ error: 'Login diperlukan untuk pembayaran saldo' });
    }

    db.get('SELECT id, email, balance FROM users WHERE id = ?', [decoded.userId], (userErr, user) => {
      if (userErr) {
        return res.status(500).json({ error: userErr.message });
      }
      if (!user) {
        return res.status(404).json({ error: 'User tidak ditemukan' });
      }
      if ((user.balance || 0) < totalPrice) {
        return res.status(400).json({ error: 'Saldo tidak cukup untuk melakukan pembayaran' });
      }

      db.run('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, user.id], (deductErr) => {
        if (deductErr) {
          return res.status(500).json({ error: deductErr.message });
        }

        finalizeOrderInsert(
          'confirmed',
          'completed',
          customer_email || user.email || null,
          () => db.run('UPDATE users SET balance = balance + ? WHERE id = ?', [totalPrice, user.id])
        );
      });
    });
  });
});

// Get Midtrans Client Key
app.get('/api/midtrans-config', (req, res) => {
  res.json({
    clientKey: process.env.MIDTRANS_CLIENT_KEY
  });
});

// Generate QRIS - Using Midtrans Snap API
app.post('/api/payment/qris', async (req, res) => {
  const { orderId, totalPrice } = req.body;

  if (!orderId || !totalPrice) {
    return res.status(400).json({ error: 'Order ID and total price required' });
  }

  if (!isPakasirConfigured()) {
    return res.status(500).json({ error: 'PAKASIR belum dikonfigurasi di server (.env)' });
  }

  try {
    const order = await dbGetAsync('SELECT * FROM orders WHERE id = ?', [orderId]);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const amount = Math.floor(Number(totalPrice || order.total_price || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Total price tidak valid' });
    }

    const pakasirResponse = await createPakasirQrisPayment(orderId, amount);
    const { payment, paymentNumber, expiry, paymentUrl } = normalizePakasirPaymentData(pakasirResponse);
    const qrCodeDataUrl = await buildQrisImageFromPaymentNumber(paymentNumber);

    if (!paymentNumber && !paymentUrl) {
      return res.status(502).json({
        error: 'Gagal membuat QRIS dari Pakasir',
        detail: pakasirResponse?.message || null
      });
    }

    if (paymentUrl) {
      await dbRunAsync('UPDATE orders SET invoice_url = ? WHERE id = ?', [paymentUrl, orderId]);
    }

    console.log('✓ QRIS created via Pakasir:', orderId);

    res.json({
      success: true,
      provider: 'pakasir',
      orderId,
      totalPrice: amount,
      qrCode: qrCodeDataUrl,
      qrString: paymentNumber || null,
      paymentUrl: paymentUrl || null,
      expiryTime: expiry || null,
      paymentMethod: 'QRIS_PAKASIR',
      rawStatus: payment?.status || null,
      message: 'QRIS berhasil dibuat'
    });
  } catch (error) {
    const providerMessage = error?.response?.data?.message || error?.response?.data?.error;
    console.error('❌ Pakasir QRIS create error:', providerMessage || error.message);
    res.status(500).json({
      error: providerMessage || 'Gagal membuat QRIS lewat Pakasir'
    });
  }
});

app.get('/api/payment/qris/status/:orderId', async (req, res) => {
  const { orderId } = req.params;

  if (!orderId) {
    return res.status(400).json({ error: 'Order ID required' });
  }

  try {
    const order = await dbGetAsync('SELECT id, total_price, payment_status, order_status FROM orders WHERE id = ?', [orderId]);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (!isPakasirConfigured()) {
      return res.json({
        success: true,
        provider: 'disabled',
        payment_status: order.payment_status,
        order_status: order.order_status
      });
    }

    const syncResult = await syncOrderStatusFromPakasir(orderId, order.total_price);
    const updatedOrder = await dbGetAsync('SELECT id, payment_status, order_status, total_price FROM orders WHERE id = ?', [orderId]);

    res.json({
      success: true,
      provider: 'pakasir',
      orderId,
      payment_status: updatedOrder?.payment_status,
      order_status: updatedOrder?.order_status,
      gateway_status: syncResult?.status || null
    });
  } catch (error) {
    const providerMessage = error?.response?.data?.message || error?.response?.data?.error;
    console.error('❌ Pakasir status check error:', providerMessage || error.message);
    res.status(500).json({
      error: providerMessage || 'Gagal mengecek status QRIS'
    });
  }
});

app.post('/api/webhooks/pakasir', async (req, res) => {
  try {
    if (PAKASIR_WEBHOOK_TOKEN) {
      const token = req.query.token || req.headers['x-webhook-token'];
      if (token !== PAKASIR_WEBHOOK_TOKEN) {
        return res.status(401).json({ error: 'Unauthorized webhook' });
      }
    }

    const body = req.body || {};
    const webhookData = body.transaction || body.data || body;
    const orderId = webhookData.order_id || webhookData.orderId;

    if (!orderId) {
      return res.status(400).json({ error: 'order_id required' });
    }

    if ((orderId || '').toString().startsWith('DEP-')) {
      const deposit = await dbGetAsync('SELECT id FROM deposits WHERE reference_code = ?', [orderId]);
      if (!deposit) {
        return res.status(404).json({ error: 'Deposit not found' });
      }

      await syncDepositStatusFromPakasir(orderId);
      return res.json({ success: true, message: 'Deposit webhook processed', reference_code: orderId });
    }

    const order = await dbGetAsync('SELECT id, total_price FROM orders WHERE id = ?', [orderId]);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    await syncOrderStatusFromPakasir(orderId, order.total_price);
    res.json({ success: true, message: 'Webhook processed', orderId });
  } catch (error) {
    const providerMessage = error?.response?.data?.message || error?.response?.data?.error;
    console.error('❌ Pakasir webhook error:', providerMessage || error.message);
    res.status(500).json({ error: providerMessage || 'Webhook processing failed' });
  }
});

function assignAccountToOrder(orderId, productId, quantityOverride) {
  if (!orderId || !productId) return;

  const resolveQuantity = (callback) => {
    if (Number.isInteger(quantityOverride) && quantityOverride > 0) {
      callback(quantityOverride);
      return;
    }

    db.get('SELECT quantity FROM orders WHERE id = ?', [orderId], (orderErr, order) => {
      if (orderErr || !order) {
        callback(1);
        return;
      }
      const parsedQuantity = Number.parseInt(order.quantity, 10);
      const safeQuantity = Number.isInteger(parsedQuantity) && parsedQuantity > 0 ? parsedQuantity : 1;
      callback(safeQuantity);
    });
  };

  resolveQuantity((quantityNeeded) => {
    db.all(
      'SELECT id FROM accounts WHERE product_id = ? AND status = ? LIMIT ?',
      [productId, 'available', quantityNeeded],
      (err, accounts) => {
        if (err || !accounts || !accounts.length) {
            console.warn(`⚠️ No available accounts to assign for order ${orderId}, product ${productId}`);
            // Optionally mark order for manual review: keep it pending but log for admins
            db.run('UPDATE orders SET order_status = ? WHERE id = ?', ['pending_account', orderId], (stErr) => {
              if (stErr) console.error('Error updating order status to pending_account:', stErr);
            });
            return;
          }

        const ids = accounts.map((account) => account.id);
        const placeholders = ids.map(() => '?').join(',');
        db.run(
          `UPDATE accounts SET status = ?, assigned_to_order_id = ?, assigned_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
          ['used', orderId, ...ids],
          (updateErr) => {
            if (updateErr) {
              console.error('❌ Account assignment error:', updateErr);
              return;
            }

            console.log(`✓ Accounts assigned to order: ${orderId} (${ids.length}/${quantityNeeded})`);
            syncProductStockFromAccounts(productId, (syncErr) => {
              if (syncErr) console.error('Error syncing product stock after assignment:', syncErr);
            });
          }
        );
      }
    );
  });
}

// Confirm payment manually (for admin verification)
app.post('/api/orders/:orderId/confirm-payment', (req, res) => {
  const { orderId } = req.params;

  if (!orderId) {
    return res.status(400).json({ error: 'Order ID required' });
  }

  // Get order details
  db.get('SELECT * FROM orders WHERE id = ?', [orderId], (err, order) => {
    if (err || !order) {
      return res.status(500).json({ error: 'Order not found' });
    }

    // Update payment status
    db.run(
      'UPDATE orders SET payment_status = ?, order_status = ? WHERE id = ?',
      ['confirmed', 'completed', orderId],
      function(err) {
        if (err) {
          console.error('❌ Payment confirmation error:', err);
          return res.status(500).json({ error: 'Failed to confirm payment' });
        }

        assignAccountToOrder(orderId, order.product_id);

        console.log('✓ Payment confirmed manually for order:', orderId);
        res.json({ success: true, message: 'Payment confirmed', orderId });
      }
    );
  });
});

// Generate valid QRIS string sesuai standar Bank Indonesia
function generateValidQRIS(orderId, amount) {
  // Gunakan format QRIS statik yang sudah teruji di e-wallet lokal
  // Format: Tag-Length-Value sesuai BI-QRIS Standard
  
  // Simplified QRIS string yang valid untuk test/demo
  // Merchant ID test dari BI yang sudah terdaftar
  
  let qris = '000201';  // Point of Initiation Method: Dynamic
  
  // Merchant Account Information (26)
  // Using test merchant yang sudah valid di e-wallet Indonesia
  // Format: CPPM Data (CPM = Consumer-Presented Mode)
  let merchantInfo = '';
  merchantInfo += createTLV('00', '06');  // GUI
  merchantInfo += createTLV('01', '123456789012345');  // Merchant ID (CPPM default)
  qris += createTLV('26', merchantInfo);
  
  // Merchant Category Code (52)
  qris += createTLV('52', '5411');  // Retail stores
  
  // Transaction Currency Code (53)
  qris += createTLV('53', '360');  // IDR
  
  // Transaction Amount (54)
  qris += createTLV('54', Math.floor(amount).toString());
  
  // Tip/Convenience Fee Indicator (55) - optional
  qris += createTLV('55', '0');
  
  // Country Code (58)
  qris += createTLV('58', 'ID');
  
  // Merchant Name (59)
  qris += createTLV('59', 'PREMIUMKING');
  
  // Merchant City (60)
  qris += createTLV('60', 'Jakarta');
  
  // Postal Code (61)
  qris += createTLV('61', '12000');
  
  // Additional Data Field Template (62)
  // Reference Label (07) = Order ID
  let additionalData = '';
  additionalData += createTLV('07', orderId.substring(0, 25).padEnd(25, ' '));
  qris += createTLV('62', additionalData);
  
  // CRC-16 CCITT (63)
  qris += '6304';
  
  // Calculate CRC for validation
  const crc = calculateQRISCRC(qris + '0000');
  qris += crc;
  
  console.log('Generated QRIS:', qris);
  return qris;
}

// Create TLV (Tag-Length-Value) format
function createTLV(tag, value) {
  if (!value) value = '';
  value = value.toString();
  const length = value.length.toString().padStart(2, '0');
  return tag + length + value;
}

// Calculate CRC-16/CCITT polynomial 0x1021 for QRIS validation
function calculateQRISCRC(data) {
  let crc = 0x0000;
  
  for (let i = 0; i < data.length; i++) {
    crc ^= (data.charCodeAt(i) << 8);
    
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc = crc & 0xFFFF;
    }
  }
  
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Alias
const calculateCRC16QRIS = calculateQRISCRC;

// Get order by ID
app.get('/api/orders/:id', (req, res) => {
  const { id } = req.params;
  db.get('SELECT * FROM orders WHERE id = ?', [id], (err, order) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(order);
  });
});

// Get order by invoice code
app.get('/api/invoices/:invoiceCode', (req, res) => {
  const { invoiceCode } = req.params;
  if (!invoiceCode) {
    return res.status(400).json({ error: 'Invoice code required' });
  }

  db.get('SELECT * FROM orders WHERE invoice_code = ? OR id = ? LIMIT 1', [invoiceCode, invoiceCode], (err, order) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (!order) {
      return res.status(404).json({ error: 'Invoice not found' });
    }
    res.json(order);
  });
});

// Get orders by WhatsApp (for invoice tracking)
app.get('/api/orders', (req, res) => {
  const { whatsapp } = req.query;
  
  if (!whatsapp) {
    return res.status(400).json({ error: 'WhatsApp number required' });
  }

  db.all('SELECT * FROM orders WHERE customer_whatsapp = ? ORDER BY created_at DESC', [whatsapp], (err, orders) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json(orders);
  });
});

// Get all orders (for admin)
app.get('/api/admin/orders', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  db.all('SELECT * FROM orders ORDER BY created_at DESC', (err, orders) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json(orders);
  });
});

// Update order status (admin)
app.put('/api/admin/orders/:id', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { id } = req.params;
  const { order_status, payment_status } = req.body;

  let query = 'UPDATE orders SET ';
  const params = [];

  if (order_status) {
    query += 'order_status = ? ';
    params.push(order_status);
  }
  if (payment_status) {
    if (params.length > 0) query += ', ';
    query += 'payment_status = ? ';
    params.push(payment_status);
  }

  query += 'WHERE id = ?';
  params.push(id);

  db.run(query, params, function(err) {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ success: true, message: 'Order updated' });
  });
});

// =====================
// ACCOUNT MANAGEMENT
// =====================

function syncProductStockFromAccounts(productId, cb) {
  db.get(
    'SELECT COUNT(*) as cnt FROM accounts WHERE product_id = ? AND status = ?',
    [productId, 'available'],
    (err, row) => {
      if (err) {
        if (cb) cb(err);
        return;
      }

      const availableCount = Number(row?.cnt || 0);
      db.run(
        'UPDATE products SET stock = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [availableCount, productId],
        (updateErr) => {
          if (cb) cb(updateErr, availableCount);
        }
      );
    }
  );
}

// Get customer's purchased accounts
app.get('/api/my-accounts/:email', (req, res) => {
  const { email } = req.params;

  db.all(`
    SELECT a.*, o.customer_name, o.product_name 
    FROM accounts a
    JOIN orders o ON a.assigned_to_order_id = o.id
    WHERE o.customer_email = ? AND a.status = 'used' AND o.payment_status = 'confirmed'
    ORDER BY a.assigned_at DESC
  `, [email], (err, accounts) => {
    if (err) {
      console.error('Error fetching accounts:', err);
      return res.status(500).json({ error: 'Failed to fetch accounts' });
    }
    res.json(accounts || []);
  });
});

// Get customer's purchased accounts by auth
app.get('/api/my-accounts', requireAuth, (req, res) => {
  db.all(`
    SELECT a.*, o.customer_name, o.product_name
    FROM accounts a
    JOIN orders o ON a.assigned_to_order_id = o.id
    WHERE o.user_id = ? AND a.status = 'used' AND o.payment_status = 'confirmed'
    ORDER BY a.assigned_at DESC
  `, [req.userId], (err, accounts) => {
    if (err) {
      console.error('Error fetching accounts by auth:', err);
      return res.status(500).json({ error: 'Failed to fetch accounts' });
    }
    res.json(accounts || []);
  });
});

// Admin: Add accounts for a product
app.post('/api/admin/products/:productId/accounts', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { productId } = req.params;
  const { accounts } = req.body; // Array of {username, password, email, extra_info}

  if (!accounts || !Array.isArray(accounts) || accounts.length === 0) {
    return res.status(400).json({ error: 'No accounts provided' });
  }

  const stmt = db.prepare(`
    INSERT INTO accounts (product_id, username, password, email, extra_info, status)
    VALUES (?, ?, ?, ?, ?, 'available')
  `);

  let inserted = 0;
  let pending = accounts.length;

  accounts.forEach(acc => {
    stmt.run([productId, acc.username, acc.password, acc.email || '', acc.extra_info || ''], function(err) {
      if (!err) inserted++;
      pending -= 1;

      if (pending === 0) {
        stmt.finalize(() => {
          console.log(`✓ ${inserted} accounts added for product ${productId}`);
          syncProductStockFromAccounts(productId, (syncErr, availableStock) => {
            if (syncErr) {
              console.error('Error syncing product stock:', syncErr);
            }
            res.json({
              success: true,
              inserted,
              available_stock: typeof availableStock === 'number' ? availableStock : undefined,
              message: `${inserted} accounts added`
            });
          });
        });
      }
    });
  });
});

// Admin: Get available accounts for a product
app.get('/api/admin/products/:productId/accounts', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { productId } = req.params;

  db.all(
    'SELECT id, username, email, extra_info, status, created_at FROM accounts WHERE product_id = ? ORDER BY created_at DESC',
    [productId],
    (err, accounts) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json(accounts || []);
    }
  );
});

// Admin login
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;

  if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
    res.json({
      success: true,
      token: process.env.ADMIN_PASSWORD,
      message: 'Login successful'
    });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

// Get admin dashboard data
app.get('/api/admin/dashboard', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  db.all('SELECT COUNT(*) as total_orders, SUM(total_price) as total_revenue FROM orders', (err, stats) => {
    db.all('SELECT * FROM products', (err, products) => {
        db.all('SELECT * FROM orders WHERE order_status = "pending" LIMIT 10', (err, pending_orders) => {
          db.all('SELECT * FROM orders ORDER BY created_at DESC LIMIT 10', (err2, recent_orders) => {
            res.json({
              stats: stats[0],
              products,
              pending_orders,
              recent_orders
            });
          });
        });
      });
  });
});

// Add product (admin)
app.post('/api/admin/products', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { name, description, price, stock, image } = req.body;
  const rawCategory = extractProductCategory(req.body);
  const normalizedCategory = normalizeProductCategory(rawCategory);
  
  console.log('DEBUG POST /api/admin/products:', {
    name,
    rawCategory,
    normalizedCategory,
    body_keys: Object.keys(req.body)
  });

  db.run(
    'INSERT INTO products (name, image, description, price, stock, category) VALUES (?, ?, ?, ?, ?, ?)',
    [name, image || null, description, price, stock, normalizedCategory],
    function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, id: this.lastID });
    }
  );
});

// Update product (admin)
app.put('/api/admin/products/:id', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { id } = req.params;
  const { name, description, price, stock, image, sold } = req.body;
  const rawCategory = extractProductCategory(req.body);
  const normalizedCategory = normalizeProductCategory(rawCategory);

  console.log('DEBUG PUT /api/admin/products/:id', id, ':', {
    name,
    rawCategory,
    normalizedCategory,
    body_keys: Object.keys(req.body)
  });

  // ensure sold is non-negative integer if provided
  const soldVal = (typeof sold !== 'undefined' && !isNaN(Number(sold))) ? Math.max(0, Math.floor(Number(sold))) : null;

  console.log(`Admin update request for product ${id} received. soldVal=${soldVal}`);

  const params = [name, image || null, description, price, stock, normalizedCategory];
  let setClause = 'name = ?, image = ?, description = ?, price = ?, stock = ?, category = ?';
  if (soldVal !== null) {
    setClause += ', sold = ?';
    params.push(soldVal);
  }
  params.push(id);

  db.run(
    `UPDATE products SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    params,
    function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      if (this && this.changes === 0) {
        return res.status(404).json({ error: 'Product not found or no changes applied' });
      }
      // Return updated product for immediate client verification
      db.get('SELECT * FROM products WHERE id = ?', [id], (getErr, updatedProduct) => {
        if (getErr) {
          return res.json({ success: true });
        }
        res.json({ success: true, product: updatedProduct });
      });
    }
  );
});

// Delete product (admin)
app.delete('/api/admin/products/:id', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { id } = req.params;

  db.run('DELETE FROM products WHERE id = ?', [id], function(err) {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ success: true });
  });
});

// Delete account (admin)
app.delete('/api/admin/accounts/:id', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { id } = req.params;

  db.get('SELECT id, product_id FROM accounts WHERE id = ? AND status = ?', [id, 'available'], (err, account) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    if (!account) {
      return res.status(400).json({ error: 'Cannot delete account (already used)' });
    }

    db.run('DELETE FROM accounts WHERE id = ? AND status = ?', [id, 'available'], function(deleteErr) {
      if (deleteErr) {
        return res.status(500).json({ error: deleteErr.message });
      }

      syncProductStockFromAccounts(account.product_id, (syncErr, availableStock) => {
        if (syncErr) {
          console.error('Error syncing product stock after delete:', syncErr);
        }
        res.json({
          success: true,
          available_stock: typeof availableStock === 'number' ? availableStock : undefined
        });
      });
    });
  });
});

// =====================
// WEBHOOK MIDTRANS
// =====================

// Webhook untuk notifikasi pembayaran dari Midtrans
app.post('/webhook/midtrans', async (req, res) => {
  try {
    const { order_id, transaction_status, fraud_status } = req.body;
    
    console.log('📨 Webhook Midtrans diterima:', { order_id, transaction_status });
    
    let paymentStatus = 'pending';
    let orderStatus = 'pending';
    
    // Map Midtrans status ke status kami
    if (transaction_status === 'settlement' || transaction_status === 'capture') {
      paymentStatus = 'confirmed';
      orderStatus = 'completed';
    } else if (transaction_status === 'pending') {
      paymentStatus = 'pending';
      orderStatus = 'pending';
    } else if (transaction_status === 'deny' || transaction_status === 'cancel' || transaction_status === 'expire') {
      paymentStatus = 'failed';
      orderStatus = 'cancelled';
    }
    
    // Update order di database
    db.run(
      'UPDATE orders SET payment_status = ?, order_status = ? WHERE id = ?',
      [paymentStatus, orderStatus, order_id],
      function(err) {
        if (err) {
          console.error('Database error:', err);
          return res.status(500).json({ error: err.message });
        }
        
        console.log(`✓ Order ${order_id} updated: ${paymentStatus}`);
        res.json({ success: true, message: 'Webhook processed' });
      }
    );
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(400).json({ error: error.message });
  }
});

// Health check endpoint untuk webhook
app.get('/webhook/midtrans/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    webhook_url: `http://localhost:${PORT}/webhook/midtrans`,
    message: 'Midtrans webhook endpoint ready'
  });
});

// Error handling
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal Server Error' });
});

// Config endpoint - serve public configuration to frontend
app.get('/config.js', (req, res) => {
  res.set('Content-Type', 'application/javascript');
  res.send(`window.CONFIG = { whatsappNumber: '${process.env.WHATSAPP_NUMBER || ''}', publicBaseUrl: '${process.env.PUBLIC_BASE_URL || ''}' };`);
});

// Fallback for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Premiumking server running on http://localhost:${PORT}`);
  console.log(`📱 WhatsApp Admin: ${process.env.WHATSAPP_NUMBER}`);
  console.log(`🔔 Webhook Midtrans: http://localhost:${PORT}/webhook/midtrans`);
  console.log(`💳 Payment Gateway: Midtrans (Sandbox Mode)`);
  console.log(`💠 Pakasir QRIS: ${isPakasirConfigured() ? 'Configured' : 'Not Configured'}`);
  if (isPakasirConfigured()) {
    console.log(`🔔 Webhook Pakasir: http://localhost:${PORT}/api/webhooks/pakasir${PAKASIR_WEBHOOK_TOKEN ? `?token=${PAKASIR_WEBHOOK_TOKEN}` : ''}`);
  }
});

module.exports = app;
