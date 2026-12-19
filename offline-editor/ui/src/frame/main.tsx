// The offline code editor's screen: the workbench's page inside the client's sandboxed frame.
// the order the window loaded them in, which decides ties: the app's own, then the code editor's styles
import '../../../../editor-common/ui/src/styles/app.css';
import '../../../../editor-common/ui/src/components/brand/theme-waypointmu.css';
import '../../../../editor-common/ui/src/components/dialogs/dialog-frame.css';
import '../../../../editor-common/ui/src/styles/codeeditor.css';
import { bootFrame } from '../../../../editor-common/ui/src/frame/boot';
import { FrameApp } from './App';
import { connect } from './connect';

bootFrame(connect, () => <FrameApp />);
