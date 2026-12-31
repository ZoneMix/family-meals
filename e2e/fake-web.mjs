// Loaded into the app's server by the tests. Names ending in .example get a public address, and
// connections to it reach the test's own web server, so no test touches the internet.
import dns from "node:dns/promises";
import http from "node:http";

const PUBLIC = "93.184.215.14";
const { lookup } = dns;
const { request } = http;
dns.lookup = async (host, options) => (host.endsWith(".example") ? [{ address: PUBLIC, family: 4 }] : lookup(host, options));
http.request = (options, ...rest) =>
  request.call(http, options.host === PUBLIC ? { ...options, host: "127.0.0.1", port: process.env.FAKE_WEB_PORT } : options, ...rest);
