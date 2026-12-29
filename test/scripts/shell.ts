// These scripts package apps on macOS and Linux and never run on Windows.
export const skipOnWindows = process.platform === 'win32' && 'a macOS or Linux script';
