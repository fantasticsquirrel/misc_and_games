import { Socket } from 'node:net';
import { isAbsolute } from 'node:path';
import { AndroidHostController } from './controller.js';
import { PrivateHostControl } from './control.js';

/** Native-only entrypoint. There is no command shell or TCP operator listener. */
export function startAndroidHost(args:readonly string[]):void {
  if(args.length!==2)throw new Error('Native private control arguments required');
  const descriptor=args.find(value=>value.startsWith('--control-fd='));
  const directory=args.find(value=>value.startsWith('--data-dir='));
  if(!descriptor||!/^--control-fd=[0-9]{1,8}$/.test(descriptor)||!directory)throw new Error('Invalid native host arguments');
  const fd=Number(descriptor.slice(13)),dataDir=directory.slice(11);
  if(fd<3||!isAbsolute(dataDir))throw new Error('Unsafe native host arguments');
  const socket=new Socket({fd,readable:true,writable:true});
  let channel:PrivateHostControl;
  const controller=new AndroidHostController(dataDir,identity=>channel.saveIdentity(identity));
  channel=new PrivateHostControl(socket,request=>controller.request(request));
  channel.once('closed',()=>{void controller.close().catch(()=>{/* Native service owns process teardown; never expose secrets in logs. */});});
}

// The native bundle supplies this exact entry file; importing controller/identity in tests has no side effects.
startAndroidHost(process.argv.slice(2));
