import { createRoot } from 'react-dom/client';
import UmppEditor from './src/components/umpp/UmppEditor';
const text = "&CMD_NPC OBJ=$+npc:@switch npchost()=1,{@pemit %#=hi},{@pemit %#=no}\n\n&CMD_X OBJ=$+x:think [if(1,a,b)];think two\n";
createRoot(document.getElementById('root')!).render(
  <UmppEditor value={text} onChange={() => {}} highlight={{ strictAdam: false, markerPattern: '^\\\\COBRALAUNCH_USER:\\s*(\\S+)' } as any} markers={[]} />,
);
(window as any).__ready = true;
