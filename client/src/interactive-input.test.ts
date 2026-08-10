import { strictEqual } from "node:assert";
import { InteractiveInput } from "./interactive-input.js";

const output: string[] = [];
const input = new InteractiveInput((message) => output.push(message));

const login = input.wait("登录完成后继续", ["", "continue"]);
strictEqual(input.consume("scan"), false);
strictEqual(input.consume(""), true);
strictEqual(await login, "");

const confirmation = input.wait("确认执行?", ["y", "confirm", "n", "cancel"]);
strictEqual(input.consume("scan"), false);
strictEqual(input.consume("y"), true);
strictEqual(await confirmation, "y");

strictEqual(input.consume("scan"), false);
strictEqual(output.join("|"), "登录完成后继续|确认执行?");

console.log("interactive-input: blank login confirmation and y confirmation passed");
