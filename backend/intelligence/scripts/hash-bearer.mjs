// Maintenance helper: receives a bearer ONLY via a secret-manager pipe; outputs its hash.
// It neither recovers tokens from hashes nor writes credential files.
import { createHash } from 'node:crypto';
if (process.argv.length !== 2 || process.stdin.isTTY) {
 console.error('Supply one bearer through stdin from your secret manager; CLI arguments and interactive echo are not accepted.');
 process.exitCode=1;
} else {
 try {
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){size+=chunk.length;if(size>256)throw new Error('invalid');chunks.push(chunk);}
  const bearer=Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/,'');
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(bearer))throw new Error('invalid');
  process.stdout.write(createHash('sha256').update(bearer,'utf8').digest('hex')+'\n');
 } catch {console.error('Invalid bearer input; no credential or digest emitted.');process.exitCode=1;}
}
