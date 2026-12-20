# Windows yt-dlp host

Install the native host to use yt-dlp from the Videos panel in Chrome.

## Installation

1. Load the `extension` folder in `chrome://extensions` in Developer mode.
2. Copy the extension ID from its card.
3. Open PowerShell in `extension/native-host` and run the installer with that ID.

```powershell
.\install.ps1 -ExtensionId YOUR_EXTENSION_ID
```

4. Reload the extension and reopen its side panel.

The installer needs Python 3.10 or later with the Python Launcher. It installs yt-dlp and PyInstaller, builds the host, and registers it for the specified extension ID. FFmpeg helps yt-dlp merge separate video and audio tracks.

## Downloads

Videos follows the general analysis preference. Choose **Always scan** or **Manual only** in Video preferences to override it. A preview appears when the page or player provides one.

Use **Activity → Diagnostics → Check local engine** to check the 0.14 host, yt-dlp, FFmpeg and FFprobe without sending any URL or cookies.

Choose **Maximum quality** or **Best available**, then select **Check file size**. The panel shows the exact size or an estimate when the source provides enough information. Open **Separate subtitle files** to select languages, then choose **Download with yt-dlp**. Videos and subtitle files go directly to `%USERPROFILE%\Downloads`. Chrome-managed downloads use the location configured in Chrome.

You can also paste a page, stream, or file address under **I have the video or page address**.

You can close the panel once a download starts. Keep Chrome running and leave the source tab open if the site requires it. Open **Videos → Download history** to see completed downloads. Clearing the history leaves the files on disk.

### Video preferences and batch downloads

- **Video preferences** saves a preferred resolution, HLS and DASH audio language, and separate subtitle languages such as `fr, en`. **Save and apply** updates detected sources.
- **yt-dlp format** defaults to Automatic. MP4 and MKV require the 0.10 native host and FFmpeg. Remuxing preserves the tracks without re-encoding and requires compatible codecs.
- **File size** can be checked automatically for a detected video page or a single embedded player when opening Videos. Automatic checks never request YouTube session cookies. The quality menu shows available estimates per resolution limit. Disable the option to check manually. Pasted addresses require a manual check.
- **Download batch** queues selected files or streams from the first 20 displayed sources. The total counts known sizes and flags missing estimates. Locked and live sources are excluded.
- **Duplicate checks** compare a digest of the source and selected options with active downloads and local history. Use **Download again** to repeat a completed transfer. Changed URLs can prevent matches.
- **Recovery** reconnects to direct files already handed to Chrome using the browser download ID. A paused transfer stays paused when Chrome supports it. If Chrome cancelled the transfer, use **Restart from beginning**. Expired URLs and separate subtitles may require reopening the source.

The background detector remembers the last 30 media responses per tab in session memory, reusing only entries from the last 30 minutes for the current document. Navigation and tab closure clear the cache. Recovery records omit source URLs and subtitle links. Private browsing skips background caching, recovery and history. Keep Chrome open for jobs still waiting in the queue, assembled HLS and DASH streams and yt-dlp transfers.

## File organization

With host 0.11 or later, enable **Downloads → File organization** to save yt-dlp videos and their subtitles under `%USERPROFILE%\Downloads\Web-utils\Videos`. The default remains `%USERPROFILE%\Downloads`. Rerun the installer if you have an older host.

## Pause and resume

If you installed an earlier host, rerun the installer and reload the extension to enable pause and resume. Older hosts still download files, but will not show the pause control.

Open **Videos → Download settings** to configure 1–4 simultaneous downloads, 0–3 automatic retries and optional notifications. Pausing a transfer makes room for another one. The host can finish the current block before it waits. **Resume** rejoins the queue if all slots are occupied. Pause is unavailable during final assembly. Keep Chrome running throughout the transfer.

### File details

The updated host reports saved subtitle filenames and the size of the final video. The host uses FFprobe when available and falls back to the downloaded format metadata.

## YouTube sign-in

YouTube session access is off by default. In **Videos → Video preferences**, you can allow a manual check or download from a YouTube tab to retry after a sign-in request. This gives the local yt-dlp host access to your session cookies in memory. Automatic estimates and private tabs are excluded. The permission and cookies are excluded from settings backups.

Download only media you are authorized to save.

## Uninstall

Run `./uninstall.ps1` from this folder to remove the Chrome registration and the compiled host.
