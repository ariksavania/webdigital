const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DEFAULT_PRODUCT_CATEGORY = 'Produk Digital';
const SOURCE_CODE_CATEGORY = 'Source Code';
const SOURCE_CODE_PRODUCT_NAMES = [
  'SOURCE CODE VISION PAY TV',
  'SOURCE CODE ZOOM CREATOR',
  'SOURCE CODE VIU PREMIUM',
  'SOURCE CODE CAPCUT TOOLS',
  'SOURCE CODE ALIGHTMOTION PREMIUM',
  'SOURCE CODE IQIYI PREMIUM 14D',
  'SOURCE CODE SCRIBD 1 BULAN',
  'SOURCE CODE SPOTIFY CREATOR',
  'SOURCE CODE PICSART CREATOR',
  'SOURCE CODE CANVA PRO'
];

const dbPath = path.join(__dirname, 'premiumking.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening database:', err);
  } else {
    console.log('Connected to SQLite database');
    initTables();
  }
});

function initTables() {
  db.serialize(() => {
    // Products table
    db.run(`
      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        price REAL NOT NULL,
        stock INTEGER DEFAULT 999,
        sold INTEGER DEFAULT 0,
        image TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Orders table
    db.run(`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        customer_name TEXT NOT NULL,
        customer_whatsapp TEXT NOT NULL,
        customer_email TEXT,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER DEFAULT 1,
        total_price REAL NOT NULL,
        payment_method TEXT,
        payment_status TEXT DEFAULT 'pending',
        order_status TEXT DEFAULT 'pending',
        invoice_url TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(product_id) REFERENCES products(id)
      )
    `);

    // Users table - untuk registration & login
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        balance REAL DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Deposits table - untuk tracking deposit transactions
    db.run(`
      CREATE TABLE IF NOT EXISTS deposits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        status TEXT DEFAULT 'pending',
        payment_method TEXT,
        reference_code TEXT UNIQUE,
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        confirmed_at DATETIME,
        FOREIGN KEY(user_id) REFERENCES users(id)
      )
    `);

    // Accounts table - store digital products (credentials)
    db.run(`
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        password TEXT NOT NULL,
        email TEXT,
        extra_info TEXT,
        status TEXT DEFAULT 'available',
        assigned_to_order_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        assigned_at DATETIME,
        FOREIGN KEY(product_id) REFERENCES products(id),
        FOREIGN KEY(assigned_to_order_id) REFERENCES orders(id)
      )
    `);

    // Add user_id column to orders if not exists
    db.run(`
      ALTER TABLE orders ADD COLUMN user_id INTEGER REFERENCES users(id)
    `, (err) => {
      // Column might already exist, ignore error
      if (err && !err.message.includes('duplicate')) {
        console.error('Error adding user_id to orders:', err);
      }
    });

    // Add invoice_code column to orders if not exists
    db.run(`
      ALTER TABLE orders ADD COLUMN invoice_code TEXT
    `, (err) => {
      if (err && !err.message.toLowerCase().includes('duplicate')) {
        console.error('Error adding invoice_code to orders:', err);
      }
    });

    // Add category column to products if not exists
    db.run(`
      ALTER TABLE products ADD COLUMN category TEXT
    `, (err) => {
      if (err && !err.message.toLowerCase().includes('duplicate')) {
        console.error('Error adding category to products:', err);
      }

      // Ensure all existing products have default category
      db.run(
        `UPDATE products
         SET category = ?
         WHERE category IS NULL OR TRIM(category) = ''`,
        [DEFAULT_PRODUCT_CATEGORY],
        (updateErr) => {
          if (updateErr) {
            console.error('Error setting default category for products:', updateErr);
            return;
          }

          // Move requested source-code products to Source Code category
          const stmt = db.prepare('UPDATE products SET category = ? WHERE UPPER(TRIM(name)) = ?');
          SOURCE_CODE_PRODUCT_NAMES.forEach((name) => {
            stmt.run(SOURCE_CODE_CATEGORY, name.toUpperCase().trim());
          });
          stmt.finalize();
        }
      );
    });

    // Add variants column to products if not exists (JSON array stored as text)
    db.run(`
      ALTER TABLE products ADD COLUMN variants TEXT
    `, (err) => {
      if (err && !err.message.toLowerCase().includes('duplicate')) {
        console.error('Error adding variants for products:', err);
      }
    });

    // Check if products table is empty, then insert default products
    db.get('SELECT COUNT(*) as count FROM products', (err, row) => {
      if (!err && row.count === 0) {
        insertDefaultProducts();
      }
    });
  });
}

function insertDefaultProducts() {
  const products = [
    {
      name: 'Canva Pro',
      description: 'Platform desain grafis populer dengan fitur premium lengkap. Cocok untuk pelajar, pebisnis, konten kreator, hingga desainer profesional.',
      price: 15000,
      stock: 999,
      category: DEFAULT_PRODUCT_CATEGORY
    },
    {
      name: 'Netflix Premium',
      description: 'Streaming film dan series tanpa batas dengan kualitas 4K Ultra. Akses ke semua konten Netflix eksklusif.',
      price: 150000,
      stock: 999,
      category: DEFAULT_PRODUCT_CATEGORY
    },
    {
      name: 'Spotify Premium',
      description: 'Musik streaming unlimited tanpa iklan. Dengarkan lagu favorit kapan saja, dimana saja dengan kualitas audio terbaik.',
      price: 120000,
      stock: 999,
      category: DEFAULT_PRODUCT_CATEGORY
    },
    {
      name: 'Google Gemini Advanced',
      description: 'AI assistant terbaru dari Google dengan kemampuan Advanced. Lebih cepat, lebih akurat, lebih powerful untuk berbagai kebutuhan.',
      price: 200000,
      stock: 999,
      category: DEFAULT_PRODUCT_CATEGORY
    },
    {
      name: 'CapCut Pro',
      description: 'Aplikasi editing video profesional tanpa watermark. Fitur lengkap untuk konten kreator TikTok, Instagram Reels, YouTube Shorts.',
      price: 45000,
      stock: 999,
      category: DEFAULT_PRODUCT_CATEGORY
    }
  ];

  const stmt = db.prepare(`
    INSERT INTO products (name, description, price, stock, category)
    VALUES (?, ?, ?, ?, ?)
  `);

  products.forEach(product => {
    stmt.run(product.name, product.description, product.price, product.stock, product.category);
  });

  stmt.finalize(() => {
    console.log('Default products inserted');
  });
}

module.exports = db;
