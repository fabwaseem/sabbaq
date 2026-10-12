import { afterEach, describe, expect, it } from "vitest";
import { graphApiBase } from "../src/modules/common/config";

const previous = process.env.WHATSAPP_GRAPH_BASE;

afterEach(() => {
  if (previous === undefined) delete process.env.WHATSAPP_GRAPH_BASE;
  else process.env.WHATSAPP_GRAPH_BASE = previous;
});

describe("graphApiBase", () => {
  it("stays on Meta when the override is unset or not a local mock", () => {
    delete process.env.WHATSAPP_GRAPH_BASE;
    expect(graphApiBase()).toBe("https://graph.facebook.com");
    process.env.WHATSAPP_GRAPH_BASE = "http://evil.example";
    expect(graphApiBase()).toBe("https://graph.facebook.com");
    process.env.WHATSAPP_GRAPH_BASE = "https://graph.facebook.com";
    expect(graphApiBase()).toBe("https://graph.facebook.com");
  });

  it("accepts a loopback mock", () => {
    process.env.WHATSAPP_GRAPH_BASE = "http://127.0.0.1:4011/";
    expect(graphApiBase()).toBe("http://127.0.0.1:4011");
  });
});
