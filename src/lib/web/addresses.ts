import { BlockList, isIP } from "node:net";

/** Networks that are not the public internet: this machine, the home, a VPN such as Tailscale, test ranges and multicast. */
const CLOSED_V4: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
];
/** Public IPv6 is all inside 2000::/3. These parts of it carry an IPv4 address or are not public. */
const CLOSED_V6: [string, number][] = [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]];

const closed = new BlockList();
CLOSED_V4.forEach(([network, prefix]) => closed.addSubnet(network, prefix, "ipv4"));
CLOSED_V6.forEach(([network, prefix]) => closed.addSubnet(network, prefix, "ipv6"));
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

/** ::ffff:10.0.0.1 and ::ffff:a00:1 fall outside 2000::/3, so an IPv4 address written as IPv6 is never public. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !closed.check(address, "ipv4");
  return version === 6 && publicV6.check(address, "ipv6") && !closed.check(address, "ipv6");
}
