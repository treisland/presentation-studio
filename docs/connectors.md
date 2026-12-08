# Connectors

Choose **Connector** in the editor toolbar and drag between two points. Near a free block, a moved template block, or a floating image, the top, right, bottom, and left anchors appear. A filled anchor indicates where releasing will attach. Release on the canvas to leave that end free, or hold **Alt** while dragging to skip attachment. **Escape** cancels the gesture.

Select a line by clicking its stroke. Drag either endpoint to another anchor or to an empty spot. In the Inspector, choose the target and anchor without dragging, or choose **Free point** and enter slide-relative coordinates. Open **Line appearance** to pick a theme or custom line color, set the weight and pattern, choose a straight or elbow path, and set an ending for each endpoint. After choosing a custom color, select **Apply color**. To remove a connector, select its stroke and press **Delete**, or use the Inspector’s trash button. Undo restores it.

Anchors are fixed to the selected edge. Moving, resizing, or rotating a target changes the endpoint. Deleting a target leaves the end at its last location. Undo restores the target and attachment together. Hiding a target retains its attachment. Copying a diagram reconnects targets copied with it. Ends connected to objects outside copied content become free points.

Connectors follow the authored layout. Give the line its own animation if it should appear or exit with the objects it connects. Connectors do not route around other objects or follow transient movement during animation.

Editable ZIPs retain attachments in a connector-capable editor. Playback ZIPs and standalone Booth display the finished lines without authoring controls. Earlier versions can display the exported straight-arrow projection and lose connector settings if the project is resaved. Save a copy before editing in an older version. Existing Arrow / Pointer objects, the AI arrow format, and Navigation arrows remain available.
