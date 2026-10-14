/** @vitest-environment node */
/** SEC-1: stored objects on local disk. See docs/backlog/SEC-1-object-store-at-rest.md §2. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { InvalidObjectKeyError, LocalObjectStore, assertObjectStoreConfigured } from "./objectStore";

const mode = (path: string) => statSync(path).mode & 0o777;

let parent: string;
let root: string;

beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), "auxel-objstore-"));
  root = join(parent, "store");
});

afterEach(() => {
  rmSync(parent, { recursive: true, force: true });
});

describe("local object store: only the app's user can read stored objects", () => {
  it("writes objects and their metadata 0600 inside a 0700 root", async () => {
    const store = new LocalObjectStore(root);
    await store.putObject({ key: "voice-samples/7.webm", body: "voice", contentType: "audio/webm" });

    expect(mode(root)).toBe(0o700);
    expect(mode(join(root, "voice-samples"))).toBe(0o700);
    expect(mode(join(root, "voice-samples/7.webm"))).toBe(0o600);
    expect(mode(join(root, "voice-samples/7.webm.meta.json"))).toBe(0o600);
  });

  it("tightens a file that already existed with wider permissions when it is written again", async () => {
    mkdirSync(join(root, "voice-samples"), { recursive: true });
    writeFileSync(join(root, "voice-samples/7.webm"), "old");
    chmodSync(join(root, "voice-samples/7.webm"), 0o644);

    await new LocalObjectStore(root).putObject({ key: "voice-samples/7.webm", body: "new" });

    expect(mode(join(root, "voice-samples/7.webm"))).toBe(0o600);
  });

  it("tightens an existing root to 0700 when the store starts", () => {
    mkdirSync(root, { recursive: true });
    chmodSync(root, 0o755);

    new LocalObjectStore(root);

    expect(mode(root)).toBe(0o700);
  });
});

describe("local object store: every key stays inside the root", () => {
  const refused = ["../outside", "voice/../../outside", "/etc/passwd", "", "voice\0x", ".", "voice/.."];

  it.each(refused)("refuses %j for put, get, delete and metadata, touching nothing outside", async (key) => {
    const store = new LocalObjectStore(root);
    writeFileSync(join(parent, "outside"), "keep");

    await expect(store.putObject({ key, body: "x" })).rejects.toBeInstanceOf(InvalidObjectKeyError);
    await expect(store.getObject(key)).rejects.toBeInstanceOf(InvalidObjectKeyError);
    await expect(store.deleteObject(key)).rejects.toBeInstanceOf(InvalidObjectKeyError);
    await expect(store.getObjectMetadata(key)).rejects.toBeInstanceOf(InvalidObjectKeyError);

    expect(existsSync(join(parent, "outside"))).toBe(true);
    expect(readdirSync(parent).sort()).toEqual(["outside", "store"]);
  });

  it("still round-trips a normal nested key", async () => {
    const store = new LocalObjectStore(root);
    await store.putObject({ key: "mail/messages/3/raw.eml", body: "mime", contentType: "message/rfc822" });

    expect((await store.getObject("mail/messages/3/raw.eml"))?.body.toString()).toBe("mime");
    await store.deleteObject("mail/messages/3/raw.eml");
    expect(await store.getObject("mail/messages/3/raw.eml")).toBeNull();
  });
});

describe("production never falls back to local disk by accident", () => {
  it("refuses production with no bucket and no explicit local root", () => {
    expect(() => assertObjectStoreConfigured({ NODE_ENV: "production" })).toThrow(/OBJECT_STORE_BUCKET/);
    expect(() =>
      assertObjectStoreConfigured({ NODE_ENV: "production", OBJECT_STORE_BUCKET: "  ", OBJECT_STORE_LOCAL_ROOT: "" }),
    ).toThrow(/OBJECT_STORE_BUCKET/);
  });

  it("accepts production with a bucket, or with a local root chosen explicitly", () => {
    expect(() => assertObjectStoreConfigured({ NODE_ENV: "production", OBJECT_STORE_BUCKET: "auxel" })).not.toThrow();
    expect(() =>
      assertObjectStoreConfigured({ NODE_ENV: "production", OBJECT_STORE_LOCAL_ROOT: "/var/lib/auxel/objects" }),
    ).not.toThrow();
  });

  it("leaves development and tests on the default local root", () => {
    expect(() => assertObjectStoreConfigured({ NODE_ENV: "development" })).not.toThrow();
    expect(() => assertObjectStoreConfigured({ NODE_ENV: "test" })).not.toThrow();
  });
});
