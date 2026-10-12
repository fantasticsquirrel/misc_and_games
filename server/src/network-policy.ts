import { isIP } from 'node:net';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

export interface ProductionNetworkSelection {
  readonly interfaceName: string;
  readonly bindAddress: string;
  readonly allowedSubnet: string;
}

interface ParsedIpv4 {
  readonly canonical: string;
  readonly value: number;
}

interface ParsedSubnet {
  readonly canonical: string;
  readonly network: number;
  readonly mask: number;
  readonly prefix: number;
}

type InterfaceMap = NodeJS.Dict<NetworkInterfaceInfo[]>;

function parseIpv4(value: string): ParsedIpv4 {
  if (isIP(value) !== 4 || !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)) {
    throw new Error('IPv4 address must use canonical dotted-decimal notation');
  }
  const octets = value.split('.').map(Number);
  if (octets.some(octet => octet > 255)) throw new Error('IPv4 octet is out of range');
  const canonical = octets.join('.');
  if (canonical !== value) throw new Error('IPv4 address is not canonical');
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  return { canonical, value: ((a * 2 ** 24) + (b * 2 ** 16) + (c * 2 ** 8) + d) >>> 0 };
}

function privateBlock(value: number): { readonly network: number; readonly mask: number } | null {
  if (((value & 0xff00_0000) >>> 0) === 0x0a00_0000) return { network: 0x0a00_0000, mask: 0xff00_0000 };
  if (((value & 0xfff0_0000) >>> 0) === 0xac10_0000) return { network: 0xac10_0000, mask: 0xfff0_0000 };
  if (((value & 0xffff_0000) >>> 0) === 0xc0a8_0000) return { network: 0xc0a8_0000, mask: 0xffff_0000 };
  return null;
}

function parsePrivateIpv4(value: string): ParsedIpv4 {
  const parsed = parseIpv4(value);
  if (!privateBlock(parsed.value)) throw new Error('Address must be canonical RFC1918 IPv4');
  return parsed;
}

function parsePrivateSubnet(value: string): ParsedSubnet {
  const match = /^([^/]+)\/(\d{1,2})$/.exec(value);
  if (!match) throw new Error('Subnet must be canonical IPv4 CIDR');
  const address = parsePrivateIpv4(match[1]!);
  const prefix = Number(match[2]);
  if (!Number.isInteger(prefix) || prefix < 8 || prefix > 32 || String(prefix) !== match[2]) {
    throw new Error('Subnet prefix must be canonical and between 8 and 32');
  }
  const mask = prefix === 32 ? 0xffff_ffff : (0xffff_ffff << (32 - prefix)) >>> 0;
  const network = (address.value & mask) >>> 0;
  if (network !== address.value) throw new Error('Subnet address must be its canonical network address');
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const block = privateBlock(network);
  if (!block || ((broadcast & block.mask) >>> 0) !== block.network) {
    throw new Error('Subnet must remain wholly inside one RFC1918 block');
  }
  return { canonical: `${address.canonical}/${prefix}`, network, mask, prefix };
}

function parseNetmask(value: string): { readonly mask: number; readonly prefix: number } {
  const parsed = parseIpv4(value);
  const inverted = (~parsed.value) >>> 0;
  if ((inverted & ((inverted + 1) >>> 0)) !== 0) throw new Error('Interface netmask must be contiguous');
  const prefix = parsed.value.toString(2).replace(/0/g, '').length;
  if (prefix < 1) throw new Error('Interface netmask must select a subnet');
  return { mask: parsed.value, prefix };
}

function isNetworkOrBroadcast(address: number, subnet: Pick<ParsedSubnet, 'network' | 'mask' | 'prefix'>): boolean {
  if (subnet.prefix >= 31) return false;
  const broadcast = (subnet.network | (~subnet.mask >>> 0)) >>> 0;
  return address === subnet.network || address === broadcast;
}

export function isCanonicalRfc1918Ipv4(value: string): boolean {
  try {
    parsePrivateIpv4(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * A validated production-only network boundary. Construction rejects loopback,
 * wildcard, public, DNS, IPv6, IPv4-mapped IPv6, missing-interface and
 * non-canonical inputs. Transport code performs this policy both before TLS and
 * again at the HTTP/WSS boundary.
 */
export class ProductionNetworkPolicy {
  readonly interfaceName: string;
  readonly bindAddress: string;
  readonly allowedSubnet: string;
  readonly #network: number;
  readonly #mask: number;
  readonly #prefix: number;

  private constructor(selection: ProductionNetworkSelection, subnet: ParsedSubnet) {
    this.interfaceName = selection.interfaceName;
    this.bindAddress = selection.bindAddress;
    this.allowedSubnet = subnet.canonical;
    this.#network = subnet.network;
    this.#mask = subnet.mask;
    this.#prefix = subnet.prefix;
  }

  static create(selection: ProductionNetworkSelection, interfaces: InterfaceMap = networkInterfaces()): ProductionNetworkPolicy {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(selection.interfaceName)) {
      throw new Error('Invalid explicit interface name');
    }
    const bind = parsePrivateIpv4(selection.bindAddress);
    const subnet = parsePrivateSubnet(selection.allowedSubnet);
    if (((bind.value & subnet.mask) >>> 0) !== subnet.network) throw new Error('Bind address is outside the allowed subnet');
    if (isNetworkOrBroadcast(bind.value, subnet)) throw new Error('Bind address cannot be the allowed subnet network or broadcast address');
    if (!Object.prototype.hasOwnProperty.call(interfaces, selection.interfaceName)) {
      throw new Error('Selected interface does not exist');
    }
    const selected = interfaces[selection.interfaceName] ?? [];
    const exact = selected.filter(entry => entry.family === 'IPv4' && entry.address === bind.canonical && !entry.internal);
    if (exact.length !== 1) throw new Error('Bind address must occur exactly once on the selected non-loopback interface');
    const interfaceAddress = exact[0]!;
    const interfaceNetmask = parseNetmask(interfaceAddress.netmask);
    if (interfaceAddress.cidr !== null && interfaceAddress.cidr !== `${bind.canonical}/${interfaceNetmask.prefix}`) {
      throw new Error('Selected interface CIDR and netmask disagree');
    }
    const interfaceNetwork = (bind.value & interfaceNetmask.mask) >>> 0;
    const interfaceSubnet = { network: interfaceNetwork, mask: interfaceNetmask.mask, prefix: interfaceNetmask.prefix };
    if (isNetworkOrBroadcast(bind.value, interfaceSubnet)) {
      throw new Error('Bind address cannot be the selected interface network or broadcast address');
    }
    const allowedBroadcast = (subnet.network | (~subnet.mask >>> 0)) >>> 0;
    if (((subnet.network & interfaceNetmask.mask) >>> 0) !== interfaceNetwork
      || ((allowedBroadcast & interfaceNetmask.mask) >>> 0) !== interfaceNetwork) {
      throw new Error('Allowed subnet must remain inside the selected interface subnet');
    }
    return new ProductionNetworkPolicy({ ...selection, bindAddress: bind.canonical }, subnet);
  }

  allowsSource(address: string | undefined): boolean {
    if (!address) return false;
    try {
      const parsed = parsePrivateIpv4(address);
      return ((parsed.value & this.#mask) >>> 0) === this.#network
        && !isNetworkOrBroadcast(parsed.value, {
          network: this.#network,
          mask: this.#mask,
          prefix: this.#prefix,
        });
    } catch {
      return false;
    }
  }
}
