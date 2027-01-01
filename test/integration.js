"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const net = require("node:net");
const path = require("node:path");
const { tests } = require("@iobroker/testing");

tests.integration(path.join(__dirname, ".."), {
  defineAdditionalTests({ suite, it }) {
    suite("Local pool", (getHarness) => {
      it("requests status and publishes acknowledged local states", async function () {
        this.timeout(30000);
        const harness = getHarness();
        const requests = [];
        const server = net.createServer((socket) => {
          let input = "";
          socket.setEncoding("utf8");
          socket.on("data", (chunk) => {
            input += chunk;
            if (!input.includes("\r\n")) return;
            requests.push(input.trim());
            const bytes = Buffer.alloc(19);
            bytes[5] = 0x07;
            bytes[7] = 32;
            bytes[15] = 38;
            const reply = { result: "ok", data: bytes.toString("hex") };
            socket.end(JSON.stringify(reply) + "\r\n");
          });
        });
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        try {
          const address = server.address();
          assert.ok(address && typeof address !== "string");
          await harness.changeAdapterConfig("intex", {
            native: {
              strategy: 4,
              hostname: address.address,
              hostport: address.port,
            },
          });
          await harness.startAdapterAndWait(true);
          assert.equal(requests.length, 1);
          const request = JSON.parse(requests[0]);
          assert.equal(request.type, 1);
          assert.equal(request.data, "8888060FEE0F01DA");
          for (const [key, value] of Object.entries({
            Heat: true,
            Temperature: 32,
            TargetTemperature: 38,
          })) {
            const id = "intex.0.localtcp.control." + key;
            const state = await harness.states.getState(id);
            assert.equal(state?.val, value, id);
            assert.equal(state?.ack, true, id);
          }
        } finally {
          server.close();
        }
      });
    });
  },
});
