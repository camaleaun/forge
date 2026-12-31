// Apps with a table, stored texts and file dialogs, built from their source like any app.
import type { Ir } from '../../src/ir/types.ts';
import { irOf } from './windows-nav-app.ts';

export const ROWS = `<column width={200}>Name</column><column width={60} align="end">Size</column><row value="a" cells={['One', 1]} /><row value="b" cells={['$& two', '2']} />`;

const HEAD = `import { __ } from 'forge';
const picked = choice('none');
const from = choice('b');
`;

// `body` is the window of the app, or (`window`) a second window that it opens.
export const tableIr = (body: string, options: { window?: boolean; css?: string } = {}): Promise<Ir> => irOf(`${HEAD}${options.window
  ? `function W() { return (<window title="W">${body}<button onClick={() => saveSettings()}>Save</button></window>); }
export const windows = { w: W };
export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }
`
  : `export default function App() { return (<window title="M">${body}</window>); }
`}`, options.css ?? '');

const TEXTS = `import { __ } from 'forge';
const dir = state('C:\\\\Downloads', { save: 'dataDir' });
`;
export const textsIr = (body: string, options: { window?: boolean; css?: string; head?: string } = {}): Promise<Ir> => irOf(`${TEXTS}${options.head ?? ''}${options.window
  ? `function W() { return (<window title="W">${body}</window>); }
export const windows = { w: W };
export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }
`
  : `export default function App() { return (<window title="M">${body}</window>); }
`}`, options.css ?? '');
