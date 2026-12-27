import { describe, expect, it } from "vitest";
import { errorText } from "./error-text";

describe("errorText", () => {
  it.each([
    [500, { error: "There is no table" }, "There is no table."],
    [503, { error: "The database is not answering. Try again later." }, "The database is not answering. Try again later."],
    [404, { error: "There is no workout with this id" }, "There is no workout with this id."],
    [404, null, "The server does not know this screen, so it is older than the app. Update it and open this again."],
    [401, { error: "no" }, "The server did not accept the token of this app."],
    [502, null, "The server answered with error 502."],
    [500, { error: " " }, "The server answered with error 500."],
    [500, { error: { code: 1 } }, "The server answered with error 500."],
  ])("says a whole sentence for %i and %j", (status, said, words) => {
    expect(errorText(status, said)).toBe(words);
  });
});
