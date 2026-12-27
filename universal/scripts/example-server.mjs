import { createServer } from "node:http";
import { answers } from "./pictures-data.ts";

/** The example data as a server, for the pictures of the iPhone app (.github/workflows/app-files.yml). */
createServer(async (req, res) => {
  const text = (await req.setEncoding("utf8").toArray()).join("");
  const answer = answers[new URL(req.url, "http://localhost").pathname];
  const said = answer === undefined ? { status: 404, body: { error: "example" } } : typeof answer === "function" ? answer({ headers: req.headers, body: text ? JSON.parse(text) : null }) : { body: answer };
  console.log(req.method, req.url, said.status ?? 200);
  res.writeHead(said.status ?? 200, { "Content-Type": "application/json", ...said.headers }).end(JSON.stringify(said.body));
}).listen(3472);
