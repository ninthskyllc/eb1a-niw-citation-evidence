// The way in: checks that this Node runs TypeScript as it is, then starts src/main.ts.
import process from "node:process";

if (Number(process.versions.node.split(".")[0]) < 24) {
  console.error(`This needs Node.js 24 or newer, and you have ${process.versions.node}. Get it at https://nodejs.org/en/download`);
  process.exitCode = 1;
}
else {
  import("./src/main.ts");
}
