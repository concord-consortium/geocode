import * as Blockly from "blockly/core";
import { javascriptGenerator } from "blockly/javascript";
import React from "react";
import styled from "styled-components";
import "../blockly-blocks/blocks";
import { dataHue, functionHue, logicHue, loopHue, mathHue, variableHue } from "../constants"; 

declare const __webpack_public_path__: string;

let loadingUID: number;

interface IProps {
  toolboxPath: string;
  initialCode?: string;
  initialCodePath?: string;
  setBlocklyCode: (code: string, workspace: any) => void;
  saveWorkspace: (workspace: any) => void;
  width: number;
  height: number;
  hideToolbox: boolean;
  blocklyRefreshCount: number;
}

interface IState {
  containerWidth: number;
  containerHeight: number;
}

const Wrapper = styled.div`
  flex: 1 1 auto;
  justify-content: flex-start;
`;
const StartBlocks = styled.div``;
interface WorkspaceProps {
  width: number;
  height: number;
}
const WorkSpace = styled.div`
  font-family: sans-serif;
  width: ${(p: WorkspaceProps) => `${p.width}px`};
  height: ${(p: WorkspaceProps) => `${p.height}px`};
`;

export default class BlocklyContainer extends React.Component<IProps, IState> {
  private workSpace: any;
  private workSpaceRef = React.createRef<HTMLDivElement>();
  private startBlockRef = React.createRef<HTMLDivElement>();

  constructor(props: IProps) {
    super(props);
    this.state = {
      containerWidth: 0,
      containerHeight: 0,
    };
  }

  public render() {
    const {width, height} = this.props;
    return (
      <Wrapper>
        <StartBlocks ref={this.startBlockRef} />
        <WorkSpace width={width} height={height} ref={this.workSpaceRef} />
      </Wrapper>
    );
  }

  public componentDidMount() {
    this.initializeBlockly();
    this.setupBlockly();
  }

  public componentDidUpdate(prevProps: IProps) {
    if ((prevProps.toolboxPath !== this.props.toolboxPath) ||
        prevProps.initialCode !== this.props.initialCode ||
        prevProps.initialCodePath !== this.props.initialCodePath ||
        prevProps.hideToolbox !== this.props.hideToolbox ||
        prevProps.blocklyRefreshCount !== this.props.blocklyRefreshCount) {
      this.setupBlockly();
    }
    if (this.workSpaceRef.current) {
      const { offsetHeight, offsetWidth } = this.workSpaceRef.current;
      if ((this.state.containerHeight !== offsetHeight || this.state.containerWidth !== offsetWidth) &&
          (offsetHeight !== 0 && offsetWidth !== 0)) {
        this.setState({ containerHeight: offsetHeight, containerWidth: offsetWidth });
        Blockly.svgResize(this.workSpace);
      }
    }
  }

  private initializeBlockly = () => {
    const {setBlocklyCode, saveWorkspace, hideToolbox} = this.props;

    javascriptGenerator.STATEMENT_PREFIX = "startStep(%1);\n";
    javascriptGenerator.STATEMENT_SUFFIX = "endStep();\n";
    javascriptGenerator.addReservedWords("highlightBlock");

    // update default colors
    Blockly.Msg.LOGIC_HUE = logicHue;
    Blockly.Msg.LOOPS_HUE = loopHue;
    Blockly.Msg.MATH_HUE = mathHue;
    Blockly.Msg.TEXTS_HUE = dataHue;
    Blockly.Msg.VARIABLES_HUE = variableHue;
    Blockly.Msg.PROCEDURES_HUE = functionHue;

    // Update the theme with the custom colors.
    // Note that some block types are placed under unusual categories in our toolboxes.
    const customTheme = Blockly.Theme.defineTheme('customTheme', {
      name: "customTheme",
      base: Blockly.Themes.Classic,
      blockStyles: {
        logic_blocks: { colourPrimary: logicHue },
        procedure_blocks: { colourPrimary: functionHue },
        loop_blocks: { colourPrimary: loopHue },
        math_blocks: { colourPrimary: dataHue },
        text_blocks: { colourPrimary: dataHue },
        variable_blocks: { colourPrimary: variableHue }
      }
    });

    // initialize blockly with options.
    // note: we need to pass in a toolbox, and it has to have categories, otherwise blockly
    // won't let us update the toolbox later with another def that includes categories
    const blockOpts = {
      media: `${__webpack_public_path__}blockly/media/`,
      theme: customTheme,
      toolbox: `
      <xml id="toolbox" style="display: none">
        <category name="Loading...">
        </category>
      </xml>
      `,
      zoom: {
        startScale: 0.8,
        maxScale: 2,
        minScale: 0.2
      },
      scrollbars: true
    };

    if (hideToolbox) {
      delete (blockOpts as Partial<typeof blockOpts>).toolbox;
    }

    if (this.workSpaceRef.current) {
      this.workSpace = Blockly.inject(this.workSpaceRef.current, blockOpts);
    }

    const myUpdateFunction = (event: any) => {
      // UI events (selecting a block, scrolling, focus changes) don't change the program. Regenerating the
      // code for them would replace the interpreter and stop a program that has just started running.
      if (event.isUiEvent) {
        // the saved workspace records whether each block comment is open
        if (event.type === Blockly.Events.BUBBLE_OPEN) saveWorkspace(this.workSpace);
        return;
      }
      const code = javascriptGenerator.workspaceToCode(this.workSpace);
      setBlocklyCode(code, this.workSpace);
    };

    this.workSpace.addChangeListener(myUpdateFunction);

  };

  private setupBlockly = async () => {
    const {toolboxPath, initialCode, initialCodePath, hideToolbox} = this.props;

    // because we may be loading in code and toolboxes asynchronously, this function may
    // occasionally complete after newer invocations have completed, overwriting the newer
    // setup. This is a quick check that only the most recent invocation will be honored.
    const currentLoadingUID = Math.random();
    loadingUID = currentLoadingUID;

    let codeString = initialCode;
    if (!codeString && initialCodePath) {
      const intialCodeResp = await fetch(initialCodePath);
      codeString = await intialCodeResp.text();
    }

    if (codeString) {
      // convert string to XML
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(codeString, "text/xml");
      // get the blocks from the XML
      const xmlBlocks = xmlDoc.getElementsByTagName("block");
      if (xmlBlocks.length) {
        // find min and max x,y of blocks
        let minX;
        let minY;
        for (const block of xmlBlocks as any) {
          const x = block.getAttribute("x");
          const y = block.getAttribute("y");
          if (x && y) {
            minX = minX ? Math.min(x, minX) : x;
            minY = minY ? Math.min(y, minY) : y;
          }
        }

        // adjust program position
        const kWorkspacePadding = 10;
        const xDelta = kWorkspacePadding - minX;
        const yDelta = kWorkspacePadding - minY;
        if (xDelta !== 0 || yDelta !== 0) {
          for (const block of xmlBlocks as any) {
            const x = block.getAttribute("x");
            const y = block.getAttribute("y");
            if (x && y) {
              const newX = parseInt(x, 10) + xDelta;
              const newY = parseInt(y, 10) + yDelta;
              block.setAttribute("x", newX.toString());
              block.setAttribute("y", newY.toString());
            }
          }
        }

        const serializer = new XMLSerializer();
        const newXmlStr = serializer.serializeToString(xmlDoc);
        codeString = newXmlStr;
      }
    }

    const toolboxResp = await fetch(toolboxPath);
    const toolbox = await toolboxResp.text();

    if (loadingUID !== currentLoadingUID) {
      return;
    }

    this.workSpace.clear();

    if (hideToolbox) {
      // the only way to remove a toolbox is to destroy blockly and recreate it without one
      this.workSpace.dispose();
      this.initializeBlockly();
    } else {
      this.workSpace.updateToolbox(toolbox);
    }

    const xml = Blockly.utils.xml.textToDom(`${codeString}`);
    Blockly.Xml.domToWorkspace(xml, this.workSpace);
    
    // We apply the xml a second time so sampleLocations and sampleCollections are populated correctly.
    // In BlocklyController.parseVariables(), sampleLocations and sampleCollections are populated, which are in turn
    // used for dropdowns in "Compute Tephra thickness" blocks. When loading blocks from xml, initial values for these
    // dropdowns specified in the xml will not exist yet, so the dropdown values will revert to options that do exist.
    // Previous versions of blockly seem to be less picky about values of dropdowns, allowing for values that don't
    // actually exist as options, but later versions do not allow this. So the first application of the xml populates
    // the dropdowns with options, and the second application sets the specified initial dropdown values correctly.
    setTimeout(() => {
      this.workSpace.clear();
      Blockly.Xml.domToWorkspace(xml, this.workSpace);
    }, 10);
  };
}
