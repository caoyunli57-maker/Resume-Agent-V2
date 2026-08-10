import { strictEqual } from "node:assert";
import { chromium } from "playwright";
import { parsePage } from "./page-parser.js";
import { resolveLocator } from "./fill/locator-resolver.js";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`
    <main>
      <button id="sidebar-nav-btn-5">6. 项目经历</button>
      <section>
        ${[0, 1, 2].map((row) => `
          <article>
            <input data-row="${row}" placeholder="请输入项目名称">
            <input data-row="${row}" placeholder="请输入职务">
            <span contenteditable="true" role="spinbutton" aria-label="年, 请选择开始时间">年</span>
            <span contenteditable="true" role="spinbutton" aria-label="年, 请选择结束时间">年</span>
            <textarea data-row="${row}" placeholder="请输入项目描述"></textarea>
          </article>
        `).join("")}
      </section>
    </main>
  `);

  const scan = await parsePage(page);
  const names = scan.formFields.filter((field) => field.placeholder === "请输入项目名称");
  const roles = scan.formFields.filter((field) => field.placeholder === "请输入职务");
  const descriptions = scan.formFields.filter((field) => field.placeholder === "请输入项目描述");
  strictEqual(names.length, 3);
  strictEqual(roles.length, 3);
  strictEqual(descriptions.length, 3);
  for (const [index, field] of names.entries()) {
    strictEqual(field.section.title, "项目经历");
    strictEqual(field.group.groupId, "project-repeat");
    strictEqual(field.group.groupIndex, index);
    strictEqual(field.group.groupTotal, 3);
    strictEqual(field.locator.placeholderIndex, index);
  }
  strictEqual(scan.formFields.filter((field) => field.group.groupId === "project-repeat").length, 15);
  // Inserting a sibling invalidates the old absolute XPath while the stable
  // placeholder occurrence still resolves the correct repeated row.
  await page.locator("main").evaluate((main) => main.prepend(document.createElement("div")));
  const secondName = await resolveLocator(page, scan.locatorMap[names[1].elementId]);
  strictEqual(secondName.found, true);
  strictEqual(await (secondName.locator as ReturnType<typeof page.locator>).getAttribute("data-row"), "1");
  console.log("page-parser-repeat: 3 complete project rows retained and grouped");
} finally {
  await browser.close();
}
