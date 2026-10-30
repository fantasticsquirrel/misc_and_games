/** Fixed, public diagnostics only. Never echo native exception text or payloads. */
const messages:Readonly<Record<string,string>>={
  ERR_HOST_BACKGROUND:'Keep Game Hub open in the foreground, then try hosting again. (HOST_BACKGROUND)',
  ERR_HOST_TIMEOUT:'The host service took too long to respond. Refresh its status before trying again. (HOST_TIMEOUT)',
  ERR_HOST_DISCONNECTED:'The host service disconnected. Refresh its status before trying again. (HOST_DISCONNECTED)',
  ERR_HOST_DETACHED:'The hosting screen closed before the action finished. Reopen host controls and refresh the status. (HOST_DETACHED)',
  ERR_HOST_REQUEST:'Android could not complete the hosting request. Refresh its status before trying again. (HOST_REQUEST)',
};
export function hostActionFailure(error:unknown):string {
  const code=error&&typeof error==='object'&&'code' in error?error.code:undefined;
  return typeof code==='string'&&Object.prototype.hasOwnProperty.call(messages,code)
    ?messages[code]!
    :'That hosting action did not finish. Refresh the host status before trying again. (HOST_ACTION_FAILED)';
}
