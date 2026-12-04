// Opens a saved application folder in Windows Explorer for the owner.
// No shell: explorer.exe is started by its full path with the folder as its only argument.
// The caller passes only a folder already checked to be inside APPLICATION_OUTPUT_FOLDER.
import {spawn} from 'node:child_process';
import path from 'node:path';

const refused = (message, code, statusCode) => Object.assign(new Error(message), {code, statusCode});

export function createExplorerFolderOpener({platform = process.platform, spawnImpl = spawn, systemRoot = process.env.SystemRoot || 'C:\\Windows'} = {}) {
  return {
    async open(folder) {
      if (platform !== 'win32') throw refused('Opening the folder is only available on Windows. Nothing was opened.', 'FOLDER_OPEN_UNSUPPORTED', 409);
      const target = String(folder || '');
      // Explorer reads a leading "/" or a comma as a switch; a checked absolute Windows path has neither at the start.
      if (!path.win32.isAbsolute(target) || target.startsWith('/') || /[\x00-\x1f",]/.test(target)) throw refused('Unsafe folder path. Nothing was opened.', 'FOLDER_OPEN_UNSAFE', 400);
      const child = spawnImpl(path.win32.join(systemRoot, 'explorer.exe'), [target], {shell: false, detached: true, stdio: 'ignore', windowsHide: false});
      // Explorer exits with code 1 even when it opens the window, so only a failure to start counts.
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', () => reject(refused('Windows Explorer could not be started. Nothing was opened.', 'FOLDER_OPEN_FAILED', 503)));
      });
      child.unref?.();
      return {opened: true};
    }
  };
}
