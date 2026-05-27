const http = require('http');

// Helper function to make HTTP requests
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
          resolve({
            status: res.statusCode,
            data: body
          });
        }
      });
    });

    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function runTests() {
  console.log('🧪 Testing Account Management System\n');

  const adminHeaders = { 'x-admin-key': 'admin123' };

  try {
    // Step 1: Get first product
    console.log('Step 1: Fetching products...');
    let res = await makeRequest('GET', '/api/products');
    if (!res.data || res.data.length === 0) {
      console.error('❌ No products found');
      process.exit(1);
    }
    const productId = res.data[0].id;
    const productName = res.data[0].name;
    console.log(`✓ Found product: ${productName} (ID: ${productId})\n`);

    // Step 2: Add test accounts
    console.log('Step 2: Adding test accounts to product...');
    const testAccounts = [
      { username: 'user1@example.com', password: 'pass123', email: 'user1@example.com', extra_info: 'Test Account 1' },
      { username: 'user2@example.com', password: 'pass456', email: 'user2@example.com', extra_info: 'Test Account 2' },
      { username: 'user3@example.com', password: 'pass789', email: 'user3@example.com', extra_info: 'Test Account 3' }
    ];
    
    res = await makeRequest('POST', `/api/admin/products/${productId}/accounts`, { accounts: testAccounts }, adminHeaders);
    if (res.status !== 200) {
      console.error('❌ Failed to add accounts:', res.data);
    } else {
      console.log(`✓ Added ${testAccounts.length} test accounts\n`);
    }

    // Step 3: List available accounts
    console.log('Step 3: Checking available accounts...');
    res = await makeRequest('GET', `/api/admin/products/${productId}/accounts`, null, adminHeaders);
    if (res.status !== 200) {
      console.error('❌ Failed to fetch accounts:', res.data);
    } else {
      const availableCount = res.data.filter(a => a.status === 'available').length;
      console.log(`✓ Available accounts: ${availableCount}\n`);
    }

    // Step 4: Create an order
    console.log('Step 4: Creating test order...');
    const orderData = {
      product_id: productId,
      customer_name: 'Test Customer',
      customer_email: 'testcustomer@example.com',
      customer_whatsapp: '628123456789',
      payment_method: 'transfer'
    };
    
    res = await makeRequest('POST', '/api/orders', orderData);
    if (res.status !== 201 && res.status !== 200) {
      console.error('❌ Failed to create order:', res.data);
      process.exit(1);
    }
    const orderId = res.data.orderId || res.data.order_id;
    console.log(`✓ Created order: ${orderId}\n`);

    // Step 5: Confirm payment (this should auto-assign account)
    console.log('Step 5: Confirming payment...');
    res = await makeRequest('POST', `/api/orders/${orderId}/confirm-payment`, {});
    if (res.status !== 200) {
      console.error('❌ Failed to confirm payment:', res.data);
    } else {
      console.log(`✓ Payment confirmed\n`);
    }

    // Step 6: Verify order updated
    console.log('Step 6: Checking order status...');
    res = await makeRequest('GET', `/api/orders/${orderId}`);
    const order = res.data;
    console.log(`✓ Order payment status: ${order.payment_status}`);
    console.log(`  Order ID from response: ${order.id}\n`);

    // Step 7: Retrieve customer accounts
    console.log('Step 7: Fetching customer accounts...');
    res = await makeRequest('GET', `/api/my-accounts/${encodeURIComponent(orderData.customer_email)}`);
    if (res.status !== 200) {
      console.error('❌ Failed to fetch customer accounts:', res.data);
    } else if (res.data.length === 0) {
      console.warn('⚠️ No accounts returned to customer');
      console.log('  This might mean auto-assignment failed. Checking accounts table...\n');

      // Debug: Check account status directly
      res = await makeRequest('GET', `/api/admin/products/${productId}/accounts`, null, adminHeaders);
      res.data.forEach(account => {
        if (account.assigned_to_order_id === orderId) {
          console.log(`✓ Found account assigned to order: ${account.username}`);
        }
      });
    } else {
      console.log(`✓ Customer has ${res.data.length} account(s):`);
      res.data.forEach((acc, i) => {
        console.log(`  ${i+1}. ${acc.username} (${acc.product_name})`);
      });
    }

    console.log('\n✅ Test completed successfully!');
    process.exit(0);

  } catch (error) {
    console.error('❌ Test error:', error.message);
    process.exit(1);
  }
}

// Wait a moment for server to be ready, then run tests
setTimeout(runTests, 2000);
