import { formatMoney } from '../domain/money.js';

/** "Your balance" line followed by every debt the customer has or is owed. */
export function formatStatus({ balance, owes, owed }) {
  return [
    `Your balance is ${formatMoney(balance)}`,
    ...owes.map((debt) => `Owed ${formatMoney(debt.amount)} to ${debt.to}`),
    ...owed.map((debt) => `Owed ${formatMoney(debt.amount)} from ${debt.from}`),
  ];
}

export function formatLogin(snapshot) {
  return [`Hello, ${snapshot.name}!`, ...formatStatus(snapshot)];
}

export function formatDeposit(result) {
  return [
    ...result.payments.map((p) => `Transferred ${formatMoney(p.amount)} to ${p.to}`),
    ...formatStatus(result),
  ];
}

/** "Transferred" is printed only when money actually moved (not for pure debt netting). */
export function formatTransfer(result) {
  return [
    ...(result.transferred > 0
      ? [`Transferred ${formatMoney(result.transferred)} to ${result.to}`]
      : []),
    ...formatStatus(result),
  ];
}

export function formatLogout({ name }) {
  return [`Goodbye, ${name}!`];
}

/** One history entry, worded from the side of the customer `me`. */
function describeEntry({ type, from, to, amount }, me) {
  const money = formatMoney(amount);
  const mine = from === me;
  switch (type) {
    case 'DEPOSIT':
      return `Deposited ${money}`;
    case 'WITHDRAW':
      return `Withdrew ${money}`;
    case 'TRANSFER':
      return mine ? `Transferred ${money} to ${to}` : `Received ${money} from ${from}`;
    case 'NEW_DEBT':
      return mine ? `New debt of ${money} to ${to}` : `New debt of ${money} from ${from}`;
    case 'DEBT_PAYMENT':
      return mine ? `Paid debt ${money} to ${to}` : `Received debt payment ${money} from ${from}`;
    case 'DEBT_REDUCED':
      return mine
        ? `Debt to ${to} reduced by ${money}`
        : `Reduced ${from}'s debt to you by ${money}`;
    default:
      throw new Error(`Unhandled history entry: ${type}`);
  }
}

const HISTORY_LIMIT = 10;

/**
 * The latest HISTORY_LIMIT transactions, newest first. Each keeps its number in the full history,
 * which starts at 1 with the oldest.
 */
export function formatHistory({ name, entries }) {
  if (entries.length === 0) {
    return ['No transactions yet'];
  }
  return entries
    .map((entry, index) => `${index + 1}. ${describeEntry(entry, name)}`)
    .slice(-HISTORY_LIMIT)
    .reverse();
}

export function formatError(err) {
  if (err.code === 'INSUFFICIENT_BALANCE') {
    return `${err.message}. Your balance is ${formatMoney(err.balance)}`;
  }
  return err.message;
}
