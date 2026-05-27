const http = require('http');

function makeRequest(method, path, data = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const defaultHeaders = {
      'Content-Type': 'application/json',
      ...headers
    };

    const options = {
      host: 'localhost',
      port: 3000,
      path: path,
      method: method,
      headers: defaultHeaders
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode,
            data: body ? JSON.parse(body) : null
          });
        } catch (e) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });

    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function runDebugTest() {
  console.log('🔍 DEBUG TEST - Checking Account Assignment\n');
  const adminHeaders = { 'x-admin-key': 'admin123' };

  try {
    // 1. Get product
    console.log('1️⃣ Fetching products...');
    let res = await makeRequest('GET', '/api/products');
    const product = res.data.find(p => p.id === 6);
    console.log(`   Product: ${product.name} (ID: ${product.id})\n`);

    // 2. Clear old accounts for clean test
    console.log('2️⃣ Clearing old test accounts...');
    res = await makeRequest('GET', `/api/admin/products/6/accounts`, null, adminHeaders);
    const oldAccounts = res.data;
    console.log(`   Old accounts: ${oldAccounts.length}`);
    
    // Delete all available (test) accounts
    for (const acc of oldAccounts) {
      if (acc.status === 'available') {
        await makeRequest('DELETE', `/api/admin/accounts/${acc.id}`, null, adminHeaders);
      }
    }
    console.log(`   ✓ Cleared available accounts\n`);

    // 3. Add EXACTLY 1 account
    console.log('3️⃣ Adding 1 test account...');
    const testAccount = {
      username: 'test_netflix_001',
      password: 'testpass_001',
      email: 'support@netflix.com',
      extra_info: 'Test Account - Single'
    };
    res = await makeRequest('POST', `/api/admin/products/6/accounts`, { accounts: [testAccount] }, adminHeaders);
    console.log(`   ✓ Added ${res.data.inserted} account\n`);

    // 4. Check inventory
    console.log('4️⃣ Checking available accounts...');
    res = await makeRequest('GET', `/api/admin/products/6/accounts`, null, adminHeaders);
    const available = res.data.filter(a => a.status === 'available').length;
    console.log(`   Available: ${available}`);
    console.log(`   Total: ${res.data.length}\n`);

    // 5. Create order
    console.log('5️⃣ Creating test order...');
    const orderData = {
      product_id: 6,
      customer_name: 'Debug Test Customer',
      customer_email: 'debug@test.com',
      customer_whatsapp: '6281234567890',
      payment_method: 'transfer'
    };
    res = await makeRequest('POST', '/api/orders', orderData);
    const orderId = res.data.orderId;
    console.log(`   Order: ${orderId}`);
    console.log(`   Email: ${orderData.customer_email}\n`);

    // 6. Confirm payment
    console.log('6️⃣ Confirming payment...');
    res = await makeRequest('POST', `/api/orders/${orderId}/confirm-payment`, {});
    console.log(`   ✓ Payment confirmed\n`);

    // 7. Check order
    console.log('7️⃣ Checking order details...');
    res = await makeRequest('GET', `/api/orders/${orderId}`);
    const order = res.data;
    console.log(`   Order ID: ${order.id}`);
    console.log(`   Payment Status: ${order.payment_status}`);
    console.log(`   Customer Email: ${order.customer_email}\n`);

    // 8. Check accounts in database
    console.log('8️⃣ Checking accounts after assignment...');
    res = await makeRequest('GET', `/api/admin/products/6/accounts`, null, adminHeaders);
    const afterAssign = res.data;
    console.log(`   Total accounts: ${afterAssign.length}`);
    afterAssign.forEach((acc, i) => {
      console.log(`     ${i+1}. ${acc.username} - Status: ${acc.status} - Assigned to: ${acc.assigned_to_order_id || 'None'}`);
    });
    console.log();

    // 9. Retrieve customer accounts
    console.log('9️⃣ Retrieving customer accounts via API...');
    res = await makeRequest('GET', `/api/my-accounts/${encodeURIComponent(orderData.customer_email)}`);
    const customerAccounts = res.data;
    console.log(`   Customer (${orderData.customer_email}) has: ${customerAccounts.length} account(s)`);
    
    if (customerAccounts.length === 0) {
      console.log('   ❌ ERROR: Customer should have 1 account but has 0!\n');
      return;
    }

    if (customerAccounts.length === 1) {
      console.log('   ✅ CORRECT: Customer has exactly 1 account\n');
      console.log(`   Account Details:`);
      const acc = customerAccounts[0];
      console.log(`     - Username: ${acc.username}`);
      console.log(`     - Product: ${acc.product_name}`);
      console.log(`     - Status: ${acc.status}`);
      console.log(`     - Assigned to Order: ${acc.assigned_to_order_id}`);
    } else {
      console.log(`   ❌ ERROR: Customer has ${customerAccounts.length} accounts, should have 1!\n`);
      customerAccounts.forEach((acc, i) => {
        console.log(`     ${i+1}. ${acc.username}`);
      });
    }

    console.log('\n✅ Debug test completed!');
    process.exit(0);

  } catch (error) {
    console.error('❌ Test error:', error.message);
    process.exit(1);
  }
}

setTimeout(runDebugTest, 1000);
