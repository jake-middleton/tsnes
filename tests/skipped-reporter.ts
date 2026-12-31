/**
 * Makes the run fail if something was skipped that should have run. Tests whose
 * files are missing skip themselves, and many are made from the files that are
 * there: without files there are no tests, which vitest counts as success. So a
 * download that went wrong would look like a good result. GitHub runs the tests
 * with this (.github/workflows/tests.yml). To do the same here:
 *
 *   npx vitest run --reporter=default --reporter=./tests/skipped-reporter.ts
 *
 * 実行されるはずのものが飛ばされていたら、全体を失敗にする。ファイルがないテストは
 * 自動的に飛ばされる。また、多くのテストは、見つかったファイルから作られる。ファイル
 * がなければテストもなく、vitest はそれを成功とみなす。そのままでは、ダウンロードに
 * 失敗しても、良い結果に見えてしまう。GitHub はこれを付けてテストを実行する
 * （.github/workflows/tests.yml）。手元で同じことをするには、上のコマンドを使う。
 */

import { basename } from "node:path";
import type { Reporter, TestModule } from "vitest/node";

/** Files in which something may be skipped, and why.
 *  一部が飛ばされてもよいファイルと、その理由。 */
const MAY_SKIP: Record<string, string> = {
  "bench.spec.ts": "only runs on request",
  "screenshot.spec.ts": "only runs on request",
  "gba-bios.spec.ts": "one part needs Nintendo's BIOS, which can't be downloaded",
};

/** What was skipped in a file: single tests, and groups without any test.
 *  ファイルの中で飛ばされたもの。個々のテストと、テストが 1 つもないグループ。 */
function skippedIn(module: TestModule): string[] {
  const names: string[] = [];
  for (const test of module.children.allTests("skipped")) names.push(test.fullName);
  for (const group of module.children.allSuites()) {
    if (group.children.size === 0) names.push(`${group.fullName} (no tests)`);
  }
  return names;
}

export default class SkippedReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]): void {
    let unexpected = 0;
    for (const module of modules) {
      const names = skippedIn(module);
      if (names.length === 0) continue;
      const file = basename(module.moduleId);
      const reason = MAY_SKIP[file];
      console.log(`${file}: ${names.length} skipped, ${reason ?? "but should have run:"}`);
      if (reason) continue;
      unexpected += names.length;
      for (const name of names) console.log(`  ${name}`);
    }
    if (unexpected > 0) {
      console.log("Are all test ROMs there? See scripts/download-*.sh.");
      process.exitCode = 1;
    }
  }
}
