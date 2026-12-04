import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executeLine } from '../src/cli/execute.js';
import { Wallet } from '../src/domain/wallet.js';
import { WalletError } from '../src/domain/errors.js';

const entry = (type, from, to, amount) => ({ type, from, to, amount });

// Runs fn while logged in as `name`, then logs out again.
function as(wallet, name, fn = () => {}) {
  wallet.login(name);
  try {
    return fn();
  } finally {
    wallet.logout();
  }
}

const historyOf = (wallet, name) => as(wallet, name, () => wallet.history().entries);

test('history lists transactions in order, skips rejected ones, and needs a login', () => {
  const wallet = new Wallet();
  assert.throws(
    () => wallet.history(),
    (err) => err instanceof WalletError && err.code === 'NOT_LOGGED_IN',
  );

  as(wallet, 'Emma');
  wallet.login('Kevin');
  assert.deepEqual(wallet.history(), { name: 'Kevin', entries: [] });

  wallet.deposit(100);
  wallet.withdraw(20);
  assert.throws(() => wallet.withdraw(500), { code: 'INSUFFICIENT_BALANCE' });
  assert.throws(() => wallet.deposit(0), { code: 'INVALID_AMOUNT' });
  assert.throws(() => wallet.transfer('Nobody', 5), { code: 'CUSTOMER_NOT_FOUND' });
  assert.throws(() => wallet.transfer('Kevin', 5), { code: 'SELF_TRANSFER' });
  wallet.transfer('Emma', 50);

  const expected = [
    entry('DEPOSIT', null, 'Kevin', 100),
    entry('WITHDRAW', 'Kevin', null, 20),
    entry('TRANSFER', 'Kevin', 'Emma', 50),
  ];
  const { entries } = wallet.history();
  assert.deepEqual(entries, expected);

  // The returned list is a copy and its entries are read-only, so the past cannot be rewritten.
  assert.throws(() => {
    entries[0].amount = 999;
  }, TypeError);
  entries.length = 0;
  assert.deepEqual(wallet.history().entries, expected);
});

test('a new debt and a debt reduction show up for both customers', () => {
  const wallet = new Wallet();
  as(wallet, 'Emma');
  as(wallet, 'Kevin', () => wallet.transfer('Emma', 40)); // Kevin has $0
  as(wallet, 'Emma', () => wallet.transfer('Kevin', 15)); // netted, no money moves

  const expected = [
    entry('NEW_DEBT', 'Kevin', 'Emma', 40),
    entry('DEBT_REDUCED', 'Kevin', 'Emma', 15),
  ];
  assert.deepEqual(historyOf(wallet, 'Kevin'), expected);
  assert.deepEqual(historyOf(wallet, 'Emma'), expected);

  // One transfer that both nets the rest of the debt and sends money: netting comes first.
  as(wallet, 'Emma', () => {
    wallet.deposit(100);
    wallet.transfer('Kevin', 35);
  });
  assert.deepEqual(historyOf(wallet, 'Emma').slice(expected.length), [
    entry('DEPOSIT', null, 'Emma', 100),
    entry('DEBT_REDUCED', 'Kevin', 'Emma', 25),
    entry('TRANSFER', 'Emma', 'Kevin', 10),
  ]);
});

test('incoming money that settles debts is recorded in the order it moves, down the chain', () => {
  const wallet = new Wallet();
  as(wallet, 'Dave');
  as(wallet, 'Carol', () => wallet.transfer('Dave', 4)); // Carol owes Dave $4
  as(wallet, 'Bob', () => wallet.transfer('Carol', 10)); // Bob owes Carol $10
  as(wallet, 'Amy', () => {
    wallet.deposit(50);
    wallet.transfer('Bob', 30);
  });

  assert.deepEqual(historyOf(wallet, 'Bob'), [
    entry('NEW_DEBT', 'Bob', 'Carol', 10),
    entry('TRANSFER', 'Amy', 'Bob', 30),
    entry('DEBT_PAYMENT', 'Bob', 'Carol', 10),
  ]);
  assert.deepEqual(historyOf(wallet, 'Carol'), [
    entry('NEW_DEBT', 'Carol', 'Dave', 4),
    entry('NEW_DEBT', 'Bob', 'Carol', 10),
    entry('DEBT_PAYMENT', 'Bob', 'Carol', 10),
    entry('DEBT_PAYMENT', 'Carol', 'Dave', 4),
  ]);
  // Payments between other customers are none of Amy's business.
  assert.deepEqual(historyOf(wallet, 'Amy'), [
    entry('DEPOSIT', null, 'Amy', 50),
    entry('TRANSFER', 'Amy', 'Bob', 30),
  ]);

  // A chain that comes back to the sender: the new debt is listed before the payment that uses it.
  const loop = new Wallet();
  as(loop, 'A');
  as(loop, 'B');
  as(loop, 'C', () => loop.transfer('A', 20));
  as(loop, 'B', () => loop.transfer('C', 20));
  as(loop, 'A', () => {
    loop.deposit(50);
    loop.transfer('B', 80);
  });
  assert.deepEqual(historyOf(loop, 'A'), [
    entry('NEW_DEBT', 'C', 'A', 20),
    entry('DEPOSIT', null, 'A', 50),
    entry('TRANSFER', 'A', 'B', 50),
    entry('NEW_DEBT', 'A', 'B', 30),
    entry('DEBT_PAYMENT', 'C', 'A', 20),
    entry('DEBT_PAYMENT', 'A', 'B', 20),
  ]);
});

test('the history command describes the example session from each side', () => {
  const wallet = new Wallet();
  const run = (...lines) => lines.flatMap((line) => executeLine(wallet, line));

  assert.deepEqual(run('login Emma', 'history').slice(-1), ['No transactions yet']);
  run('deposit 100', 'logout');
  run('login Kevin', 'deposit 80', 'transfer Emma 50', 'transfer Emma 100', 'deposit 30', 'logout');
  run('login Emma', 'transfer Kevin 30', 'logout');
  run('login Kevin', 'deposit 100', 'withdraw 20');

  // Newest first; the number is the position counted from the very first transaction.
  assert.deepEqual(run('history'), [
    '10. Withdrew $20',
    '9. Paid debt $10 to Emma',
    '8. Deposited $100',
    '7. Debt to Emma reduced by $30',
    '6. Paid debt $30 to Emma',
    '5. Deposited $30',
    '4. New debt of $70 to Emma',
    '3. Transferred $30 to Emma',
    '2. Transferred $50 to Emma',
    '1. Deposited $80',
  ]);

  // Only the last 10 are shown, so an 11th transaction pushes the first one off the list.
  run('deposit 5');
  const latest = run('history');
  assert.equal(latest.length, 10);
  assert.equal(latest[0], '11. Deposited $5');
  assert.equal(latest[9], '2. Transferred $50 to Emma');

  assert.deepEqual(run('logout', 'login Emma', 'history').slice(-7), [
    '7. Received debt payment $10 from Kevin',
    "6. Reduced Kevin's debt to you by $30",
    '5. Received debt payment $30 from Kevin',
    '4. New debt of $70 from Kevin',
    '3. Received $30 from Kevin',
    '2. Received $50 from Kevin',
    '1. Deposited $100',
  ]);
});
