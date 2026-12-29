@echo off
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "%~dp0..\src\cli\forge.ts" %*
exit /b %ERRORLEVEL%
