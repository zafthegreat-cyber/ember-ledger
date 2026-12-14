import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CSV_WORKER_THRESHOLD, rowsToCsv, rowsToCsvAsync, setCsvWorkerFactory } from "../src/features/exports/csv.js";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const start = app.indexOf("  async function downloadRecordFile(");
const end = app.indexOf("  function createBetaBackup(", start);
assert.ok(start > 0 && end > start);
const source = app.slice(start, end);
const savedRecords = { items: [{ id: "existing", quantity: 4 }], settings: { theme: "dark" } };
const original = JSON.stringify(savedRecords);
const downloads = [], notices = [];
let native = false, reject = false, abortDuringExport = false;
const scope = { current: new AbortController() };
const context = vm.createContext({
  Blob, Date, JSON, String, Object, Error,
  rowsToCsvAsync,
  fileExportScopeRef: scope,
  isNativePlatform: () => native,
  exportFile: async (request) => {
    if (reject) throw new Error("Synthetic canceled share");
    downloads.push({ name: request.filename, body: await request.blob.text(), signal: request.signal });
    if (abortDuringExport) scope.current.abort();
    return { shared: native };
  },
  setVaultToast: message => notices.push(message),
  showAppMessage: message => notices.push(message),
  setBackupImportMessage: message => notices.push(message),
  createBetaBackup: () => savedRecords,
  yearEndTaxSummary: { year: "2026", expenses: { count: 1 }, mileage: { tripCount: 0 }, inventory: { itemCount: 0 }, sales: { count: 0 } },
  reportMileageVehicles: [{ id: "car", miles: 5 }],
  reportRecords: { sales: [{ id: "sale", quantity: 1 }] }, salesSummary: { count: 1 },
  activeForgeWorkspace: { name: "Synthetic" }, activeWorkspace: null,
  buildTaxRecordExportRows: () => [{ id: "tax", amount: 5 }],
  buildMileageExportRows: () => [{ id: "car", miles: 5 }],
  buildSalesExportRows: () => [{ id: "sale", quantity: 1 }],
  // 2026-10-30 (#33-#35): exports can leave buyer/driver names and notes out.
  exportIncludePrivateFields: true,
  stripPrivateSaleFields: (sale) => sale,
  stripPrivateTripFields: (trip) => trip,
});
vm.runInContext(source, context);

await context.downloadBackup();
assert.deepEqual(JSON.parse(downloads.at(-1).body), savedRecords);
assert.match(downloads.at(-1).name, /^code3tcg-beta-backup-.*\.json$/);
await context.downloadCSV("test.csv", [{ name: 'A "quoted" item', count: 2 }]);
assert.equal(downloads.at(-1).body, 'name,count\n"A ""quoted"" item","2"');
// Exercise the real async serializer through App's callback, including its
// worker handoff. No replacement serializer can hide changes to CSV contents.
const workerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
const largeRows = Array.from({ length: CSV_WORKER_THRESHOLD }, (_, index) => ({ name: `Item ${index}`, quantity: index + 1 }));
const largeOriginal = JSON.stringify(largeRows);
let workerMessage, completeWorker, workerTerminations = 0;
Object.defineProperty(globalThis, "Worker", { configurable: true, writable: true, value: function TestWorker() {} });
setCsvWorkerFactory(() => ({
  postMessage(message) {
    workerMessage = message;
    completeWorker = () => this.onmessage({ data: { csv: rowsToCsv(message.rows) } });
  },
  terminate() { workerTerminations++; },
}));
try {
  const beforeWorker = downloads.length;
  const pending = context.downloadCSV("large.csv", largeRows);
  assert.equal(downloads.length, beforeWorker, "the file is not exported before CSV serialization finishes");
  assert.equal(workerMessage.type, "csv");
  assert.equal(workerMessage.rows, largeRows);
  completeWorker();
  await pending;
  assert.equal(downloads.length, beforeWorker + 1);
  assert.equal(downloads.at(-1).name, "large.csv");
  assert.equal(downloads.at(-1).body, rowsToCsv(largeRows));
  assert.equal(workerTerminations, 1);
  const beforeSwitch = downloads.length;
  const pendingSwitch = context.downloadCSV("old-account.csv", largeRows);
  scope.current.abort();
  scope.current = new AbortController();
  completeWorker();
  await pendingSwitch;
  assert.equal(downloads.length, beforeSwitch, "CSV serialization from the old account cannot export under a new account scope");
  assert.equal(JSON.stringify(largeRows), largeOriginal, "serialization preserves the original rows");
} finally {
  if (workerDescriptor) Object.defineProperty(globalThis, "Worker", workerDescriptor);
  else delete globalThis.Worker;
}
for (const method of ["downloadYearEndTaxSummary", "downloadMileageRecords", "downloadSalesRecords"]) {
  for (const format of ["json", "csv"]) {
    const before = downloads.length;
    await context[method](format);
    assert.equal(downloads.length, before + 1);
    assert.ok(downloads.at(-1).name.endsWith(`.${format}`));
  }
}
native = true;
notices.length = 0;
await context.downloadBackup();
assert.ok(notices.every(message => !/exported|complete/i.test(message)), "Native share cannot prove the chosen target saved the file");
reject = true; notices.length = 0;
await context.downloadSalesRecords("csv");
assert.equal(notices.length, 1);
assert.match(notices[0], /not completed/);
reject = false; abortDuringExport = true; notices.length = 0;
await context.downloadBackup();
assert.equal(notices.length, 0, "Late export completion cannot update a changed account");
const before = downloads.length;
await context.downloadBackup();
assert.equal(downloads.length, before, "Aborted account cannot export again");
assert.equal(JSON.stringify(savedRecords), original);
console.log("PASS legacy native exports: original backup/CSV content, six business export paths, share wording, failure, and account-change cancellation; source data unchanged.");
