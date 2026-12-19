// The object editor's screen: the editor's page inside the client's sandboxed frame.
// the order the window loaded them in, which decides ties: the app's own, then the editor
// workspace, and the code editor last
import '../../../../editor-common/ui/src/styles/app.css';
import '../../../../editor-common/ui/src/components/brand/theme-waypointmu.css';
import '../../../../editor-common/ui/src/components/dialogs/dialog-frame.css';
import '../styles/editorworkspace.css';
import '../../../../editor-common/ui/src/styles/codeeditor.css';
import { bootFrame } from '../../../../editor-common/ui/src/frame/boot';
import { FrameApp } from './App';
import { connect } from './connect';

bootFrame(connect, (controller) => <FrameApp controller={controller} />);
