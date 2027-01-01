"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const proxyquire = require("proxyquire");

class Adapter extends EventEmitter {
  constructor() {
    super();
    this.config = { strategy: 4, hostport: 8990, interval: 1 };
    this.log = { debug() {} };
    this.states = new Map();
  }

  subscribeStates() {}
  setObjectNotExists() {}
  async setObjectNotExistsAsync() {}
  setState(id, value, ack) {
    assert.equal(ack, true, id);
    this.states.set(id, value);
  }
}

const createAdapter = proxyquire("./main", {
  "@iobroker/adapter-core": { Adapter, "@noCallThru": true },
});

async function localAdapter() {
  const adapter = createAdapter();
  // Keep the real local command mapping, without a controller or a TCP socket.
  adapter.initDevice = async () => {};
  adapter.updateLocalDevice = async () => {};
  await adapter.onReady();
  clearInterval(adapter.updateInterval);
  adapter.states.clear();
  return adapter;
}

async function parse(adapter, flags, temperature, target) {
  const bytes = Buffer.alloc(19);
  bytes[5] = flags;
  bytes[7] = temperature;
  bytes[15] = target;
  await adapter.parseUpdateDevices("localtcp", {
    data: { result: "ok", data: bytes.toString("hex") },
  });
}

test("local status updates the existing control and raw state paths", async () => {
  const adapter = await localAdapter();
  await parse(adapter, 0x07, 32, 38);
  const states = adapter.states;
  assert.equal(states.get("localtcp.control.Power"), true);
  assert.equal(states.get("localtcp.control.Filter"), true);
  assert.equal(states.get("localtcp.control.Heat"), true);
  assert.equal(states.get("localtcp.control.Bubble"), false);
  assert.equal(states.get("localtcp.control.Temperature"), 32);
  assert.equal(states.get("localtcp.control.TargetTemperature"), 38);
  assert.equal(states.get("localtcp.control.Celsius"), true);
  assert.equal(states.get("localtcp.status.value5"), 7);
  assert.equal(states.get("info.connection"), true);

  await parse(adapter, 0x03, 33, 38);
  assert.equal(states.get("localtcp.control.Heat"), false);
  assert.equal(states.get("localtcp.control.Filter"), true);
});

test("a pool error code does not overwrite the last water temperature", async () => {
  const adapter = await localAdapter();
  await parse(adapter, 0x01, 30, 38);
  await parse(adapter, 0x01, 190, 38);
  assert.equal(adapter.states.get("localtcp.control.Error"), 90);
  assert.equal(adapter.states.get("localtcp.control.Temperature"), 30);
  await parse(adapter, 0x01, 31, 38);
  assert.equal(adapter.states.get("localtcp.control.Error"), 0);
});

test("a timeout reply publishes no status or connection update", async () => {
  const adapter = await localAdapter();
  await adapter.parseUpdateDevices("localtcp", { data: { result: "timeout" } });
  assert.equal(adapter.states.size, 0);
});
