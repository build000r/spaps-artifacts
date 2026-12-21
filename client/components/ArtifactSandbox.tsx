import React, { useMemo } from 'react';

interface ArtifactSandboxProps {
  title: string;
  compiledJs: string;
  compiledCss: string;
  className?: string;
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

function escapeInlineScript(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
}

export function buildSandboxSrcDoc(compiledJs: string, compiledCss: string): string {
  const safeCss = escapeInlineStyle(compiledCss);
  const safeJs = escapeInlineScript(compiledJs);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:;" />
    <style>html,body,#root{margin:0;padding:0;min-height:100%;}body{background:#faf9f7;color:#171615;}${safeCss}</style>
  </head>
  <body>
    <div id="root"></div>
    <script>${safeJs}</script>
  </body>
</html>`;
}

export const ArtifactSandbox: React.FC<ArtifactSandboxProps> = ({
  title,
  compiledJs,
  compiledCss,
  className = '',
}) => {
  const srcDoc = useMemo(
    () => buildSandboxSrcDoc(compiledJs, compiledCss),
    [compiledJs, compiledCss],
  );

  return (
    <iframe
      title={`Artifact preview: ${title}`}
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      className={`w-full h-full border-0 bg-[#faf9f7] ${className}`}
      data-testid="artifact-sandbox-iframe"
    />
  );
};
