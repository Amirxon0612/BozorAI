import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';

const privateIPs = new BlockList();
for (const [ip, mask] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
  ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['224.0.0.0', 3]]) privateIPs.addSubnet(ip, mask, 'ipv4');

export async function publicIPv4(host) {
  let timer;
  try {
    const addresses = await Promise.race([
      lookup(host, { family: 4, all: true }),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Source DNS lookup timed out.')), 4000);
      }),
    ]);
    if (!addresses.length || addresses.some(({ address }) => privateIPs.check(address, 'ipv4'))) {
      throw new Error('The source DNS resolved to a restricted address.');
    }
    return addresses[0].address;
  } finally { clearTimeout(timer); }
}
