// Both trees get main's native-feel.mjs. A lost wait is recorded and the probe goes on; the page then says whether its
// save ended all the same, and whether it is still the same page.
import { readFileSync, writeFileSync } from "node:fs";
const [, , dir, mainDir] = process.argv;
let s = readFileSync(`${mainDir}/test/native-feel.mjs`, "utf8");
const swap = (from, to) => { if (s.split(from).length !== 2) throw new Error(`not once: ${from}`); s = s.replace(from, to); };
swap("async function restStepperRelease(page) {", `async function lostWait(page, error, which, iteration) {
  const ended = await page.waitForFunction(() => window.__ended === 1, undefined, { timeout: 8000 }).then(() => true, () => false);
  const page2 = await page.evaluate(() => performance.timeOrigin);
  const again = await page.evaluate(() => window.__repforgeStorage.flush()).then(() => true, (e) => String(e));
  console.log("LOST " + JSON.stringify({ which, iteration, ended, samePage: page2 === globalThis.__origin, again, error: error.message.slice(0, 60) }));
}
async function restStepperRelease(page) {
  globalThis.__origin = await page.evaluate(() => performance.timeOrigin);`);
swap(`      await page.evaluate(async () => {
        await window.__repforgeStorage.flush();
        const io = window.RepForgeDurableState.storageIO;`, `      await page.evaluate(async () => { window.__ended = 0; await window.__repforgeStorage.flush(); window.__ended = 1; })
        .catch((error) => lostWait(page, error, "before the hold", iteration));
      await page.evaluate(() => {
        const io = window.RepForgeDurableState.storageIO;`);
swap(`      await page.evaluate(async () => {
        window.__releaseRestWrite();
        await window.__repforgeStorage.flush();
      });`, `      await page.evaluate(async () => { window.__ended = 0; window.__releaseRestWrite(); await window.__repforgeStorage.flush(); window.__ended = 1; })
        .catch((error) => lostWait(page, error, "after the hold", iteration));`);
swap("console.log(`\\n${results.passed} passed", "console.log(`DONE ${results.failed}`);\nconsole.log(`\\n${results.passed} passed");
writeFileSync(`${dir}/test/native-feel.mjs`, s);
// simulation.mjs is the same file on both trees; its first lost wait ends it, as in CI.
