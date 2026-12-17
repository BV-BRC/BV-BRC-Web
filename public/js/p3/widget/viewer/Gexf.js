define([
    "dojo/_base/declare", "dijit/layout/BorderContainer", "dijit/layout/ContentPane", 
    "dojo/_base/lang", "dojo/on", "dojo/topic", "dojo/request", "dojo/when",
    "../../WorkspaceManager", "../../util/PathJoin", 
    "dojo/query", "dojo/dom-geometry", "dojo/dom-style", "dojo/dom-construct",
    "../ActionBar", "../ItemDetailPanel", "../PerspectiveToolTip", "dojo/dom-class",
    "../SelectionToGroup", "dijit/Dialog",
    "dijit/TooltipDialog", "dijit/popup", "dijit/registry", "../../auth/authHeaders",
    "./phylotree/phylotree_svg"

], function(
    declare, BorderContainer, ContentPane, 
    lang, on, Topic, xhr, when,
    WorkspaceManager, PathJoin, 
    query, domGeom, domStyle, domConstruct,
    ActionBar, ItemDetailPanel, PerspectiveToolTipDialog, domClass,
    SelectionToGroup, Dialog,
    TooltipDialog, popup, registry, authHeader,
    PhyloTreeModule
){
    var scriptsReady = false;
    var pendingCallbacks = [];

    var originalJQuery;
    var original$;
    
var loadGexfDependencies = function(callback) {
        var stylesToLoad =[
            '/vendor/gexf-js/styles/jquery-ui-1.10.3.custom.min.css',
            '/vendor/gexf-js/styles/gexfjs.css?v=20261214b',
            '/js/p3/resources/phylotree.css'
        ];

        stylesToLoad.forEach(function(href){
            if (!document.querySelector('link[href="' + href + '"]')) {
                var link = document.createElement('link');
                link.rel = 'stylesheet';
                link.type = 'text/css';
                link.href = href;
                
                // --- NEW: Tag the CSS element ---
                link.setAttribute('data-gexf-dep', 'true'); 
                
                document.getElementsByTagName('head')[0].appendChild(link);
            }
        });

        if (scriptsReady) { callback(); return; }
        pendingCallbacks.push(callback);
        if (pendingCallbacks.length > 1) { return; }

        // --- NEW: Snapshot the original, site-wide jQuery before legacy scripts overwrite it ---
        if (typeof originalJQuery === 'undefined') {
            originalJQuery = window.jQuery;
            original$ = window.$;
        }
        
        var scriptsToLoad =[
            '/vendor/gexf-js/js/jquery-2.0.2.min.js',
            '/vendor/gexf-js/js/jquery-ui-1.10.4.custom.min.js',
            '/vendor/gexf-js/js/jquery.mousewheel.min.js',
            '/vendor/gexf-js/js/gexfjs.js?v=20261215b'
        ];
        
        var loadScript = function(index) {
            if (index >= scriptsToLoad.length) {
                scriptsReady = true;
                pendingCallbacks.forEach(function(cb){ cb(); });
                pendingCallbacks =[];
                return;
            }
            var script = document.createElement('script');
            script.type = 'text/javascript';
            script.src = scriptsToLoad[index];
            
            // --- NEW: Tag the Script element ---
            script.setAttribute('data-gexf-dep', 'true');
            
            script.onload = function() { loadScript(index + 1); };
            script.onerror = function() { console.error("Failed to load:", scriptsToLoad[index]); };
            document.getElementsByTagName('head')[0].appendChild(script);
        };
        loadScript(0);
    };

    // INHERITANCE CHANGE: Inherit from BorderContainer to manage layout
    return declare([BorderContainer], { 
        "baseClass": "Gexf",
        "disabled": false,
        "path": "",
        "file": null,
        "genomeNameMap": null,
        "sequenceNameMap": null,
        "namesLoading": false,
        "gutters": false, // No spacing between regions
        "graphSummary": null,
        "design": "headline",
        _resizeHandle: null,
        
        // Data management properties
        selection: null,
        containerType: "feature_data", // Default assumption

        // HTML Template for the CENTER region (The Graph)
        // Note: We hide the old #leftcolumn sidebar here
        graphTemplateString: `
            <div class="GEXFView" style="position: relative; width: 100%; height: 100%; overflow: hidden;">
                <style>
                    /* Default graph background to clean white instead of legacy grey gradient */
                    .GEXFView,
                    .GEXFView .gradient {
                        background-color: #ffffff !important;
                        background-image: none !important;
                    }

                    /* Force canvas container to top-left of the CENTER pane */
                    #zonecentre { top: 0 !important; left: 0 !important; }
                    
                    #overviewzone {
                        position: absolute !important;
                        top: 14px !important;
                        left: 14px !important;
                        bottom: auto !important;
                        right: auto !important;
                        z-index: 1500 !important;
                        background: rgba(255,255,255,0.7);
                        border: 1px solid #999;
                    }

                    /* Ensure vertical zoom slider track, fill range, and handle always render cleanly */
                    #zoomSlider {
                        position: relative !important;
                        width: 10px !important;
                        height: 120px !important;
                        margin: 0 auto !important;
                        background: #ffffff !important;
                        border: 1px solid #aaa !important;
                        border-radius: 4px !important;
                    }

                    #zoomSlider .ui-slider-range {
                        position: absolute !important;
                        z-index: 1 !important;
                        left: 0 !important;
                        bottom: 0 !important;
                        width: 100% !important;
                        display: block !important;
                        border: 0 !important;
                        background: linear-gradient(90deg, #f59e0b 0%, #fbbf24 100%) !important;
                        border-bottom-left-radius: 3px !important;
                        border-bottom-right-radius: 3px !important;
                    }

                    #zoomSlider .ui-slider-handle {
                        position: absolute !important;
                        z-index: 2 !important;
                        width: 16px !important;
                        height: 16px !important;
                        left: -4px !important;
                        margin-left: 0 !important;
                        margin-bottom: -8px !important;
                        background: #f8fafc !important;
                        border: 1px solid #94a3b8 !important;
                        border-radius: 4px !important;
                        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2) !important;
                        cursor: pointer !important;
                        outline: none !important;
                    }

                    #zoomSlider .ui-slider-handle:hover,
                    #zoomSlider .ui-slider-handle:focus {
                        background: #fef3c7 !important;
                        border-color: #f59e0b !important;
                    }

                    /* HIDE THE OLD LEGACY SIDEBAR - We use ItemDetailPanel now */
                    #leftcolumn, #unfold {
                        display: none !important;
                    }
                    #titlebar {
                        position: absolute !important;
                        top: 0 !important;
                        left: 0 !important;
                        width: 100% !important;
                        height: 0px !important; /* Don't take up space */
                        
                        margin: 0 !important;
                        padding: 0 !important;
                        
                        /* CRITICAL: Allow children to be seen outside this 0px box */
                        overflow: visible !important;
                        
                        pointer-events: none !important;
                        z-index: 2000 !important; /* Highest layer */
                    }

                    /* Hide Main Title */
                    #maintitle {
                        display: none !important;
                    }
                    /* Search Bar Styling (Top-Right Corner of Center Graph Pane) */
                    #recherche {
                        position: absolute !important;
                        top: 14px !important;
                        right: 16px !important;
                        left: auto !important;
                        bottom: auto !important;
                        display: flex !important;
                        align-items: center !important;
                        gap: 4px !important;
                        background: rgba(255, 255, 255, 0.96) !important;
                        padding: 4px 6px 4px 12px !important;
                        border: 1px solid #cbd5e1 !important;
                        border-radius: 20px !important;
                        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.12) !important;
                        pointer-events: auto !important;
                        z-index: 2001 !important;
                        transition: border-color 0.15s ease, box-shadow 0.15s ease !important;
                    }

                    #recherche:focus-within {
                        border-color: #7b1fa2 !important;
                        box-shadow: 0 3px 12px rgba(123, 31, 162, 0.22) !important;
                    }

                    #searchinput {
                        position: static !important;
                        float: none !important;
                        top: auto !important; left: auto !important;
                        display: inline-block !important;
                        vertical-align: middle !important;
                        width: 310px !important;
                        height: 24px !important;
                        line-height: 24px !important;
                        font-size: 13px !important;
                        color: #1e293b !important;
                        background: transparent !important;
                        border: none !important;
                        outline: none !important;
                        padding: 0 4px !important;
                        margin: 0 !important;
                        pointer-events: auto !important;
                        visibility: visible !important;
                        opacity: 1 !important;
                    }

                    #searchinput::placeholder {
                        color: #94a3b8 !important;
                        font-style: normal !important;
                    }

                    #searchclear {
                        position: static !important;
                        display: none;
                        align-items: center !important;
                        justify-content: center !important;
                        width: 20px !important;
                        height: 20px !important;
                        border: none !important;
                        border-radius: 50% !important;
                        background: #e2e8f0 !important;
                        color: #475569 !important;
                        font-size: 14px !important;
                        line-height: 1 !important;
                        padding: 0 !important;
                        margin: 0 2px !important;
                        cursor: pointer !important;
                        pointer-events: auto !important;
                    }

                    #searchclear:hover {
                        background: #cbd5e1 !important;
                        color: #0f172a !important;
                    }

                    #searchsubmit {
                        position: static !important;
                        float: none !important;
                        top: auto !important; left: auto !important;
                        display: inline-flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                        width: auto !important;
                        height: 24px !important;
                        padding: 0 11px !important;
                        margin: 0 !important;
                        border: none !important;
                        border-radius: 14px !important;
                        background: #6a1b9a !important;
                        color: #ffffff !important;
                        font-size: 12px !important;
                        font-weight: 600 !important;
                        text-indent: 0 !important;
                        cursor: pointer !important;
                        pointer-events: auto !important;
                        visibility: visible !important;
                        opacity: 1 !important;
                        transition: background 0.15s ease !important;
                    }

                    #searchsubmit:hover {
                        background: #4a148c !important;
                    }

                    /* Autocomplete Dropdown Styling */
                    #autocomplete {
                        position: absolute !important;
                        top: 52px !important;
                        right: 16px !important;
                        left: auto !important;
                        width: 430px !important;
                        max-height: 360px !important;
                        overflow-y: auto !important;
                        display: none;
                        background: #ffffff !important;
                        border: 1px solid #cbd5e1 !important;
                        border-radius: 10px !important;
                        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18) !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        z-index: 2002 !important;
                        pointer-events: auto !important;
                        list-style: none !important;
                    }

                    #autocomplete .ac-container {
                        float: none !important;
                        width: 100% !important;
                        border: none !important;
                        background: transparent !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }

                    #autocomplete .ac-header {
                        position: sticky !important;
                        top: 0 !important;
                        z-index: 2 !important;
                        display: flex !important;
                        align-items: center !important;
                        justify-content: space-between !important;
                        padding: 6px 12px !important;
                        background: #f8fafc !important;
                        border-bottom: 1px solid #e2e8f0 !important;
                        font-size: 11.5px !important;
                        color: #475569 !important;
                        float: none !important;
                    }

                    #autocomplete .ac-select-all {
                        display: inline-block !important;
                        padding: 2px 8px !important;
                        background: #f3e5f5 !important;
                        border: 1px solid #ce93d8 !important;
                        border-radius: 10px !important;
                        color: #6a1b9a !important;
                        font-weight: 600 !important;
                        font-size: 11px !important;
                        text-decoration: none !important;
                    }

                    #autocomplete .ac-select-all:hover {
                        background: #6a1b9a !important;
                        color: #ffffff !important;
                        border-color: #6a1b9a !important;
                    }

                    #autocomplete ul.ac-list {
                        float: none !important;
                        width: 100% !important;
                        list-style: none !important;
                        margin: 0 !important;
                        padding: 4px 0 !important;
                    }

                    #autocomplete li.ac-item {
                        float: none !important;
                        width: 100% !important;
                        height: auto !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        border-bottom: 1px solid #f1f5f9 !important;
                    }

                    #autocomplete li.ac-item:last-child {
                        border-bottom: none !important;
                    }

                    #autocomplete li.ac-item a {
                        display: block !important;
                        width: 100% !important;
                        height: auto !important;
                        box-sizing: border-box !important;
                        padding: 6px 12px !important;
                        background: #ffffff !important;
                        color: #1e293b !important;
                        text-decoration: none !important;
                        font-weight: normal !important;
                    }

                    #autocomplete li.ac-item.hover a,
                    #autocomplete li.ac-item a:hover {
                        background: #f3e5f5 !important;
                        color: #38006b !important;
                    }

                    #autocomplete .ac-row-top {
                        display: flex !important;
                        align-items: center !important;
                        gap: 8px !important;
                        float: none !important;
                        border: none !important;
                        background: transparent !important;
                    }

                    #autocomplete .ac-color-dot {
                        display: inline-block !important;
                        width: 10px !important;
                        height: 10px !important;
                        border-radius: 50% !important;
                        border: 1px solid rgba(0,0,0,0.25) !important;
                        flex-shrink: 0 !important;
                        float: none !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }

                    #autocomplete .ac-title {
                        font-size: 12.5px !important;
                        font-weight: 500 !important;
                        color: inherit !important;
                        line-height: 1.3 !important;
                        word-break: break-word !important;
                        float: none !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }

                    #autocomplete .ac-match {
                        color: #6a1b9a !important;
                        font-weight: 700 !important;
                        background: rgba(213, 0, 249, 0.10) !important;
                        padding: 0 1px !important;
                        border-radius: 2px !important;
                    }

                    #autocomplete .ac-row-sub {
                        display: flex !important;
                        flex-wrap: wrap !important;
                        align-items: center !important;
                        gap: 5px !important;
                        margin-top: 3px !important;
                        padding-left: 18px !important;
                        float: none !important;
                        border: none !important;
                        background: transparent !important;
                    }

                    #autocomplete .ac-badge {
                        display: inline-block !important;
                        font-size: 10.5px !important;
                        line-height: 1.2 !important;
                        padding: 1px 6px !important;
                        border-radius: 4px !important;
                        float: none !important;
                        margin: 0 !important;
                    }

                    #autocomplete .ac-badge-id {
                        background: #f1f5f9 !important;
                        color: #475569 !important;
                        border: 1px solid #cbd5e1 !important;
                    }

                    #autocomplete .ac-badge-fam {
                        background: #e0f2fe !important;
                        color: #0369a1 !important;
                        border: 1px solid #bae6fd !important;
                    }

                    #autocomplete .ac-badge-block {
                        background: #fef3c7 !important;
                        color: #92400e !important;
                        border: 1px solid #fde68a !important;
                    }

                    #autocomplete .ac-badge-gen {
                        background: #dcfce7 !important;
                        color: #166534 !important;
                        border: 1px solid #bbf7d0 !important;
                    }

                    #autocomplete .ac-badge-feat {
                        background: #fae8ff !important;
                        color: #86198f !important;
                        border: 1px solid #f5d0fe !important;
                    }

                    #autocomplete .ac-badge-filtered {
                        background: #fee2e2 !important;
                        color: #991b1b !important;
                        border: 1px solid #fecaca !important;
                    }

                    #autocomplete .ac-empty {
                        padding: 12px 14px !important;
                        font-size: 12.5px !important;
                        color: #64748b !important;
                        text-align: center !important;
                        float: none !important;
                        border: none !important;
                    }

                    /* Floating Selection Mode Toolbar (Box | Brush | Strand) */
                    #gexf-select-toolbar {
                        position: absolute;
                        bottom: 14px;
                        left: 50%;
                        transform: translateX(-50%);
                        z-index: 2002;
                        display: none;
                        align-items: center;
                        gap: 8px;
                        padding: 5px 10px;
                        background: rgba(255, 255, 255, 0.96);
                        border: 1px solid #cbd5e1;
                        border-left: 3.5px solid #8e24aa;
                        border-radius: 999px;
                        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.16);
                        font-family: Helvetica, Arial, sans-serif;
                        font-size: 12px;
                        color: #1e293b;
                        user-select: none;
                        white-space: nowrap;
                        max-width: calc(100% - 96px);
                    }

                    #gexf-select-toolbar .gexf-sel-group {
                        display: inline-flex;
                        align-items: center;
                        background: #f1f5f9;
                        padding: 2px;
                        border-radius: 999px;
                        border: 1px solid #e2e8f0;
                        gap: 2px;
                    }

                    #gexf-select-toolbar .gexf-sel-btn {
                        border: none;
                        background: transparent;
                        color: #475569;
                        font-size: 11.5px;
                        font-weight: 600;
                        padding: 3px 9px;
                        border-radius: 999px;
                        cursor: pointer;
                        display: inline-flex;
                        align-items: center;
                        gap: 4px;
                        transition: background 0.12s ease, color 0.12s ease;
                    }

                    #gexf-select-toolbar .gexf-sel-btn:hover {
                        color: #0f172a;
                        background: rgba(255, 255, 255, 0.7);
                    }

                    #gexf-select-toolbar .gexf-sel-btn.active {
                        background: #8e24aa;
                        color: #ffffff;
                        box-shadow: 0 1px 3px rgba(142, 36, 170, 0.35);
                    }

                    #gexf-select-toolbar .gexf-sel-btn.strand-active {
                        background: #0284c7;
                        color: #ffffff;
                        box-shadow: 0 1px 3px rgba(2, 132, 199, 0.35);
                    }

                    #gexf-brush-controls {
                        display: none;
                        align-items: center;
                        gap: 6px;
                        padding-left: 6px;
                        border-left: 1px solid #e2e8f0;
                    }

                    #gexf-brush-erase-btn {
                        border: 1px solid #cbd5e1;
                        background: #f8fafc;
                        color: #6b21a8;
                        font-size: 11px;
                        font-weight: 700;
                        padding: 2px 8px;
                        border-radius: 999px;
                        cursor: pointer;
                    }

                    #gexf-brush-erase-btn.erase-active {
                        background: #fef2f2;
                        border-color: #fca5a5;
                        color: #dc2626;
                    }

                    #gexf-brush-size {
                        width: 68px;
                        cursor: pointer;
                        accent-color: #8e24aa;
                        margin: 0;
                    }

                    #gexf-select-hint {
                        font-size: 11px;
                        color: #64748b;
                        padding-left: 6px;
                        border-left: 1px solid #e2e8f0;
                    }

                    @media (max-width: 1100px) {
                        #gexf-select-hint {
                            display: none;
                        }
                    }

                    #gexf-sel-count-badge {
                        display: none;
                        font-size: 11px;
                        font-weight: 700;
                        color: #6b21a8;
                        background: #f3e8ff;
                        border: 1px solid #d8b4fe;
                        padding: 1px 7px;
                        border-radius: 999px;
                    }

                    #gexf-sel-clear-btn {
                        border: 1px solid #e2e8f0;
                        background: #f8fafc;
                        color: #475569;
                        font-size: 11px;
                        font-weight: 600;
                        padding: 2px 8px;
                        border-radius: 999px;
                        cursor: pointer;
                    }

                    #gexf-sel-clear-btn:hover {
                        background: #fee2e2;
                        border-color: #fecaca;
                        color: #b91c1c;
                    }

                    #gexf-sel-close-btn {
                        border: none;
                        background: transparent;
                        color: #64748b;
                        font-size: 15px;
                        font-weight: bold;
                        line-height: 1;
                        padding: 2px 5px;
                        border-radius: 50%;
                        cursor: pointer;
                    }

                    #gexf-sel-close-btn:hover {
                        background: #f1f5f9;
                        color: #0f172a;
                    }
                </style>
                <div id="zonecentre" class="gradient" style="position: relative; width: 100%; height: 100%;">
                    <canvas id="carte" width="0" height="0"></canvas>
                    <ul id="ctlzoom">
                        <li><a href="#" id="zoomPlusButton"></a></li>
                        <li id="zoomSliderzone"><div id="zoomSlider"></div></li>
                        <li><a href="#" id="zoomMinusButton"></a></li>
                        <li><a href="#" id="lensButton"></a></li>
                        <li><a href="#" id="edgesButton"></a></li>
                    </ul>
                    <div id="gexf-select-toolbar">
                        <div class="gexf-sel-group">
                            <button type="button" id="gexf-sel-tool-box" class="gexf-sel-btn active" onclick="window.setGexfSelectTool('box'); return false;" title="Rectangle Marquee: Drag box to select (Shift/Cmd+Drag to add, Alt+Drag to subtract)">&#9634; Box</button>
                            <button type="button" id="gexf-sel-tool-brush" class="gexf-sel-btn" onclick="window.setGexfSelectTool('brush'); return false;" title="Circular Paint Brush: Click or drag continuously along angled/curved segments (Alt or Erase to remove, [ / ] to resize)">&#9679; Brush</button>
                            <button type="button" id="gexf-sel-tool-strand" class="gexf-sel-btn" onclick="window.setGexfSelectTool('strand'); return false;" title="1-Click Collinear Strand: Hover any node to preview maximal unbranched segment, click to accumulate/toggle (Alt+Click to remove)">&#10239; Strand</button>
                        </div>
                        <div id="gexf-brush-controls">
                            <button type="button" id="gexf-brush-erase-btn" onclick="window.toggleGexfBrushErase(); return false;" title="Toggle Paint (+) vs. Erase (-) brush mode (or hold Alt/Option)">+ Paint</button>
                            <input type="range" id="gexf-brush-size" min="6" max="80" step="2" value="22" oninput="window.setGexfBrushRadius(this.value);" title="Brush radius (Shortcut: [ and ] keys)" />
                            <span id="gexf-brush-size-val" style="font-size:11px; color:#475569; min-width:28px;">22px</span>
                        </div>
                        <span id="gexf-select-hint">Drag box &middot; Shift add &middot; Alt subtract &middot; Space pan</span>
                        <span id="gexf-sel-count-badge">0</span>
                        <button type="button" id="gexf-sel-clear-btn" onclick="window.displayNode(-1); return false;" title="Clear active node selection (keeps SELECT toolbar open)">Clear</button>
                        <button type="button" id="gexf-sel-close-btn" onclick="window.setGexfSelectMode(false); return false;" title="Exit SELECT mode (Esc)">&times;</button>
                    </div>
                </div>
                <div id="overviewzone" class="gradient">
                    <canvas id="overview" width="0" height="0"></canvas>
                </div>
                <div id="titlebar">
                    <div id="maintitle"></div>
                    <form id="recherche">
                        <i class="fa icon-search" style="color:#64748b; font-size:13px; margin-right:2px; pointer-events:none;"></i>
                        <input id="searchinput" autocomplete="off" placeholder="Search gene, product, family (PGF), or feature ID..." />
                        <button id="searchclear" type="button" title="Clear search">&times;</button>
                        <button id="searchsubmit" type="submit" title="Center and inspect matching node (Enter)">Find</button>
                    </form>
                </div>
                <div id="autocomplete"></div>
            </div>
        `,

        // Define Actions (copied and adapted from MSATree/GenomeList)
        selectionActions: [
            [
                "ToggleItemDetail",
                "fa icon-chevron-circle-right fa-2x",
                {
                    label: "HIDE",
                    persistent: true,
                    validTypes: ["*"],
                    tooltip: "Toggle Details Pane"
                },
                function(selection, container, button){
                    var children = this.getChildren();
                    if(children.some(function(child){ return this.itemDetailPanel && (child.id == this.itemDetailPanel.id); }, this)){
                        this.removeChild(this.itemDetailPanel);
                        query(".ActionButtonText", button).forEach(function(node){ node.innerHTML = "DETAILS"; });
                        query(".ActionButton", button).forEach(function(node){ domClass.remove(node, "icon-chevron-circle-right"); domClass.add(node, "icon-chevron-circle-left"); });
                    }else{
                        this.addChild(this.itemDetailPanel);
                        query(".ActionButtonText", button).forEach(function(node){ node.innerHTML = "HIDE"; });
                        query(".ActionButton", button).forEach(function(node){ domClass.remove(node, "icon-chevron-circle-left"); domClass.add(node, "icon-chevron-circle-right"); });
                    }
                },
                true
            ],
            [
                "ToggleTree",
                "fa icon-sitemap fa-2x",
                {
                    label: "TREE",
                    persistent: true,
                    validTypes: ["*"],
                    tooltip: "Toggle Coordinated Phylogenetic Tree Pane"
                },
                function(selection, container, button){
                    if (!this.treePane) return;
                    var children = this.getChildren();
                    if (children.some(function(child){ return child.id === this.treePane.id; }, this)){
                        this.removeChild(this.treePane);
                        if (button) button.style.color = "";
                        this.resize();
                    } else {
                        this.addChild(this.treePane);
                        if (button) button.style.color = "#1565c0";
                        this.resize();
                        var self = this;
                        setTimeout(function() {
                            if (!self.phyloTree) {
                                self.initPhyloTree();
                            } else {
                                self.phyloTree.resize();
                                self.syncGraphStateToTree();
                            }
                        }, 50);
                    }
                },
                true
            ],
            [
                "BoxSelect",
                "fa icon-object-ungroup fa-2x",
                {
                    label: "SELECT",
                    persistent: true,
                    validTypes: ["*"],
                    validContainerTypes: ["*"],
                    tooltip: "Toggle Selection Tools: Box Marquee, Circular Paint Brush, or 1-Click Collinear Strand",
                    ignoreDataType: true
                },
                function(selection, container, button) {
                    if (window.GexfJS && GexfJS.params) {
                        var nextActive = !GexfJS.params.boxSelectMode;
                        if (window.setGexfSelectMode) {
                            window.setGexfSelectMode(nextActive, button);
                        } else {
                            GexfJS.params.boxSelectMode = nextActive;
                            this.syncSelectToolbarUI(button);
                        }
                    }
                },
                true
            ],
            [
                "ColorSelection",
                "fa icon-paint-brush fa-2x",
                {
                    label: "PIN",
                    persistent: true,
                    validTypes: ["*"],
                    validContainerTypes:["*"],
                    tooltip: "Pin & Color Current Graph Selection",
                    ignoreDataType: true
                },
                function (selection) {
                    this._editingPinName = null;
                    // Open the tooltip dialog we built in postCreate
                    popup.open({
                        popup: this.colorMenu,
                        around: this.selectionActionBar._actions.ColorSelection.button,
                        orient: ["above", "below"] // Action bar is on bottom right, "above" works well
                    });
                    if (window.GexfJS && GexfJS.params && this.colorMenuDiv) {
                        var nameInput = this.colorMenuDiv.querySelector("#gexfPinNameInput");
                        if (nameInput) {
                            var visitInfo = this.getActiveVisitCardInfo ? this.getActiveVisitCardInfo() : null;
                            nameInput.value = (visitInfo && visitInfo.label) || GexfJS.params.currentHighlightName || "Custom Selection";
                        }
                    }
                },
                true
            ],
            [
                "VisualSettings",
                "fa icon-eye fa-2x",
                {
                    label: "VISUALS",
                    persistent: true,
                    validTypes: ["*"],
                    validContainerTypes: ["*"],
                    tooltip: "Adjust Graph Visuals (Background, Highlight, Edge Color & Weight, Label Color)",
                    ignoreDataType: true
                },
                function (selection) {
                    popup.open({
                        popup: this.visualsMenu,
                        around: this.selectionActionBar._actions.VisualSettings.button,
                        orient: ["above", "below"]
                    });
                    if (this.visualsMenuDiv) {
                        var bgPicker = this.visualsMenuDiv.querySelector('#gexfBgColorPicker');
                        if (bgPicker) bgPicker.value = this.customBgColor || '#ffffff';

                        var hlVal = (window.GexfJS && GexfJS.params && GexfJS.params.highlightColorOverride) || this.customHlColor || '#d500f9';
                        var hlPicker = this.visualsMenuDiv.querySelector('#gexfHlColorPicker');
                        if (hlPicker) hlPicker.value = hlVal;

                        var edgeVal = (window.GexfJS && GexfJS.params && GexfJS.params.edgeColorOverride) || this.customEdgeColor || '#6e7681';
                        var edgePicker = this.visualsMenuDiv.querySelector('#gexfEdgeColorPicker');
                        if (edgePicker) edgePicker.value = edgeVal;

                        var hmToggle = this.visualsMenuDiv.querySelector('#gexfHeatmapEdgesToggle');
                        if (hmToggle) {
                            hmToggle.checked = (window.GexfJS && GexfJS.params && typeof GexfJS.params.heatmapEdges === 'boolean')
                                ? GexfJS.params.heatmapEdges
                                : (this.customHeatmapEdges !== false);
                        }
                        var hmRow = this.visualsMenuDiv.querySelector('#gexfHeatmapEdgesRow');
                        if (hmRow) {
                            var isDefMuted = Boolean(window.GexfJS && GexfJS.params && GexfJS.params.muteDefaultColors);
                            hmRow.style.display = isDefMuted ? 'none' : 'flex';
                        }

                        var arrowToggle = this.visualsMenuDiv.querySelector('#gexfEdgeArrowsToggle');
                        if (arrowToggle) {
                            arrowToggle.checked = (window.GexfJS && GexfJS.params && typeof GexfJS.params.showEdgeArrows === 'boolean')
                                ? GexfJS.params.showEdgeArrows
                                : (this.customEdgeArrows !== false);
                        }

                        var crossToggle = this.visualsMenuDiv.querySelector('#gexfCrossEdgesToggle');
                        if (crossToggle) {
                            var hideCross = (window.GexfJS && GexfJS.params && typeof GexfJS.params.hideCrossRepliconEdges === 'boolean')
                                ? GexfJS.params.hideCrossRepliconEdges
                                : Boolean(this.customHideCrossEdges);
                            crossToggle.checked = !hideCross;
                        }

                        var specMaskToggle = this.visualsMenuDiv.querySelector('#gexfSpecMaskToggle');
                        if (specMaskToggle) {
                            specMaskToggle.checked = (window.GexfJS && GexfJS.params && typeof GexfJS.params.specialtyFadeActive === 'boolean')
                                ? GexfJS.params.specialtyFadeActive
                                : (this.customSpecialtyFade !== false);
                        }

                        var ewVal = (window.GexfJS && GexfJS.params && typeof GexfJS.params.defaultEdgeWidth === 'number' && !isNaN(GexfJS.params.defaultEdgeWidth))
                            ? GexfJS.params.defaultEdgeWidth
                            : (this.customEdgeWidth || 1.0);
                        var ewSlider = this.visualsMenuDiv.querySelector('#gexfEdgeWeightSlider');
                        if (ewSlider) ewSlider.value = ewVal;
                        var ewInput = this.visualsMenuDiv.querySelector('#gexfEdgeWeightInput');
                        if (ewInput) ewInput.value = ewVal;

                        var lblVal = (window.GexfJS && GexfJS.params && GexfJS.params.labelColorOverride) || this.customLblColor || '#000000';
                        var lblPicker = this.visualsMenuDiv.querySelector('#gexfLblColorPicker');
                        if (lblPicker) lblPicker.value = lblVal;
                    }
                },
                true
            ],
            [
                "ResetColors",
                "fa icon-reset fa-2x",
                {
                    label: "RESET COLORS",
                    validTypes: ["*"],
                    multiple: true, // Allow it to work regardless of selection count
                    tooltip: "Clear all pinned colors",
                    validContainerTypes: ["feature_data", "genome_data"]
                },
                function(selection){
                    if (window.GexfJS && GexfJS.params) {
                        GexfJS.params.userPins = {}; // Clear user pins
                        GexfJS.params.activePinFilter = {};
                        this.setActiveColorLayer('conservation');
                        
                        if (this.itemDetailPanel.customDisplayNode && this.itemDetailPanel.customDisplayNode.innerHTML.indexOf("Graph Summary") !== -1) {
                            this.showDefaultSummary(); // Clear the Pinned Manifest UI
                        }
                    }
                },
                true
            ],
            [
                "ViewFeatureItem",
                "MultiButton fa icon-selection-Feature fa-2x",
                {
                    label: "FEATURE",
                    validTypes: ["*"],
                    multiple: false,
                    ignoreDataType: true,
                    tooltip: "Switch to Feature View. Press and Hold for more options.",
                    validContainerTypes: ["feature_data"],
                    pressAndHold: function(selection, button, opts, evt){
                        var sel = selection && selection[0];
                        var featureId = sel && (sel.feature_id || sel.patric_id);
                        if (!featureId) return;
                        popup.open({
                            popup: new PerspectiveToolTipDialog({
                                perspective: "Feature",
                                perspectiveUrl: "/view/Feature/" + encodeURIComponent(featureId)
                            }),
                            around: button,
                            orient: ["below"]
                        });
                    }
                },
                function(selection){
                    var sel = selection && selection[0];
                    var featureId = sel && (sel.feature_id || sel.patric_id);
                    if (!featureId) return;
                    Topic.publish("/navigate", { href: "/view/Feature/" + encodeURIComponent(featureId) + "#view_tab=overview", target: "blank" });
                },
                false
            ],
            [
                "ViewFeatureItems",
                "MultiButton fa icon-selection-FeatureList fa-2x",
                {
                    label: "FEATURES",
                    validTypes: ["*"],
                    multiple: true,
                    min: 2,
                    max: 10000,
                    ignoreDataType: true,
                    tooltip: "Switch to Feature List View. Press and Hold for more options.",
                    validContainerTypes: ["feature_data"],
                    pressAndHold: function(selection, button, opts, evt){
                        var realFeatureIds = [];
                        var patricIds = [];
                        (selection || []).forEach(function(x){
                            if (!x) return;
                            if (x.feature_id && String(x.feature_id).indexOf("fig|") !== 0) {
                                realFeatureIds.push(x.feature_id);
                            } else if (x.patric_id || x.feature_id) {
                                patricIds.push(encodeURIComponent(x.patric_id || x.feature_id));
                            }
                        });
                        var queryPart = "";
                        if (realFeatureIds.length > 0 && patricIds.length === 0) {
                            queryPart = "in(feature_id,(" + realFeatureIds.join(",") + "))";
                        } else if (patricIds.length > 0 && realFeatureIds.length === 0) {
                            queryPart = "in(patric_id,(" + patricIds.join(",") + "))";
                        } else if (realFeatureIds.length > 0 && patricIds.length > 0) {
                            queryPart = "or(in(feature_id,(" + realFeatureIds.join(",") + ")),in(patric_id,(" + patricIds.join(",") + ")))";
                        }
                        if (!queryPart) return;
                        popup.open({
                            popup: new PerspectiveToolTipDialog({
                                perspective: "FeatureList",
                                perspectiveUrl: "/view/FeatureList/?" + queryPart
                            }),
                            around: button,
                            orient: ["below"]
                        });
                    }
                },
                function(selection){
                    var realFeatureIds = [];
                    var patricIds = [];
                    (selection || []).forEach(function(x){
                        if (!x) return;
                        if (x.feature_id && String(x.feature_id).indexOf("fig|") !== 0) {
                            realFeatureIds.push(x.feature_id);
                        } else if (x.patric_id || x.feature_id) {
                            patricIds.push(encodeURIComponent(x.patric_id || x.feature_id));
                        }
                    });
                    var queryPart = "";
                    if (realFeatureIds.length > 0 && patricIds.length === 0) {
                        queryPart = "in(feature_id,(" + realFeatureIds.join(",") + "))";
                    } else if (patricIds.length > 0 && realFeatureIds.length === 0) {
                        queryPart = "in(patric_id,(" + patricIds.join(",") + "))";
                    } else if (realFeatureIds.length > 0 && patricIds.length > 0) {
                        queryPart = "or(in(feature_id,(" + realFeatureIds.join(",") + ")),in(patric_id,(" + patricIds.join(",") + ")))";
                    }
                    if (!queryPart) return;
                    Topic.publish("/navigate", {
                        href: "/view/FeatureList/?" + queryPart + "#view_tab=features",
                        target: "blank"
                    });
                },
                false
            ],
            [
                "ViewGenomeItem",
                "MultiButton fa icon-selection-Genome fa-2x",
                {
                    label: "GENOME",
                    validTypes: ["*"],
                    multiple: false,
                    ignoreDataType: true,
                    tooltip: "Switch to Genome View. Press and Hold for more options.",
                    validContainerTypes: ["feature_data", "genome_data"],
                    pressAndHold: function(selection, button, opts, evt){
                        var sel = selection && selection[0];
                        if (!sel || !sel.genome_id) return;
                        popup.open({
                            popup: new PerspectiveToolTipDialog({
                                perspective: "Genome",
                                perspectiveUrl: "/view/Genome/" + sel.genome_id
                            }),
                            around: button,
                            orient: ["below"]
                        });
                    }
                },
                function(selection){
                    var sel = selection && selection[0];
                    if (!sel || !sel.genome_id) return;
                    Topic.publish("/navigate", { href: "/view/Genome/" + sel.genome_id, target: "blank" });
                },
                false
            ],
            [
                "ViewGenomeItems",
                "MultiButton fa icon-selection-GenomeList fa-2x",
                {
                    label: "GENOMES",
                    validTypes: ["*"],
                    multiple: true,
                    min: 2,
                    max: 0,
                    ignoreDataType: true,
                    tooltip: "Switch to Genome List View. Press and Hold for more options.",
                    validContainerTypes: ["feature_data", "genome_data"],
                    pressAndHold: function(selection, button, opts, evt){
                        var genome_ids = [];
                        (selection || []).forEach(function(sel){
                            if (sel && sel.genome_id && genome_ids.indexOf(sel.genome_id) === -1) {
                                genome_ids.push(sel.genome_id);
                            }
                        });
                        if (genome_ids.length === 0) return;
                        popup.open({
                            popup: new PerspectiveToolTipDialog({
                                perspective: "GenomeList",
                                perspectiveUrl: "/view/GenomeList/?eq(*,*)&genome(in(genome_id,(" + genome_ids.join(",") + ")))"
                            }),
                            around: button,
                            orient: ["below"]
                        });
                    }
                },
                function(selection){
                    var genome_ids = [];
                    (selection || []).forEach(function(sel){
                        if (sel && sel.genome_id && genome_ids.indexOf(sel.genome_id) === -1) {
                            genome_ids.push(sel.genome_id);
                        }
                    });
                    if (genome_ids.length === 0) return;
                    Topic.publish("/navigate", {
                        href: "/view/GenomeList/?eq(*,*)&genome(in(genome_id,(" + genome_ids.join(",") + ")))#view_tab=genomes",
                        target: "blank"
                    });
                },
                false
            ],
            [
                "AddGroup",
                "fa icon-object-group fa-2x",
                {
                    label: "GROUP",
                    ignoreDataType: true,
                    multiple: true,
                    validTypes: ["*"],
                    requireAuth: true,
                    max: 10000,
                    tooltip: "Add selection to a new or existing Feature or Genome group",
                    validContainerTypes: ["feature_data", "genome_data"]
                },
                function(selection, containerWidget){
                    var dlg = new Dialog({ title: 'Add selected items to group' });
                    var type;

                    if (!containerWidget) {
                        return;
                    }

                    if (containerWidget.containerType == 'genome_data') {
                        type = 'genome_group';
                    } else if (containerWidget.containerType == 'feature_data') {
                        type = 'feature_group';
                    }

                    if (!type) {
                        console.error('Missing type for AddGroup');
                        return;
                    }
                    var defaultFolder = WorkspaceManager.getDefaultFolder(type);
                    var stg = new SelectionToGroup({
                        selection: selection,
                        selectType: true,
                        type: type,
                        inputType: containerWidget.containerType,
                        path: defaultFolder
                    });
                    on(dlg.domNode, 'dialogAction', function (evt) {
                        dlg.hide();
                        setTimeout(function () {
                        dlg.destroy();
                        }, 2000);
                    });
                    domConstruct.place(stg.domNode, dlg.containerNode, 'first');
                    stg.startup();
                    dlg.startup();
                    dlg.show();

                },
                false
            ],
            [
                "CopySelection",
                "fa icon-clipboard2 fa-2x",
                {
                    label: "COPY",
                    ignoreDataType: true,
                    multiple: true,
                    validTypes: ["*"],
                    max: 0,
                    tooltip: "Copy Selection to Clipboard (Family IDs, Function Descriptions, Feature IDs, Genome IDs, Sequence IDs, Node IDs, TSV/CSV Table, or Subgraph in chat format)",
                    validContainerTypes: ["*"]
                },
                function(selection, container, button) {
                    if (!this.copyMenu || !this.copyMenuDiv) return;
                    var copyData = this.getCopySelectionData();
                    var hdrEl = this.copyMenuDiv.querySelector("#gexfCopyHeader");
                    if (hdrEl) {
                        var nCnt = copyData.nodeRows.length;
                        var fCnt = copyData.featureIdList.length;
                        hdrEl.textContent = "Copy Selection (" + nCnt + (nCnt === 1 ? " node" : " nodes") + (fCnt > 0 ? (", " + fCnt + (fCnt === 1 ? " feature" : " features")) : "") + ") as...";
                    }
                    var setBadge = lang.hitch(this, function(sel, count) {
                        var el = this.copyMenuDiv.querySelector(sel);
                        if (el) el.textContent = "(" + count + ")";
                    });
                    setBadge("#gexfCopyCountFam", copyData.familyList.length);
                    setBadge("#gexfCopyCountFunc", copyData.functionList.length);
                    setBadge("#gexfCopyCountFeat", copyData.featureIdList.length);
                    setBadge("#gexfCopyCountGenomes", copyData.genomeIdList.length);
                    setBadge("#gexfCopyCountSeqs", copyData.sequenceIdList.length);
                    setBadge("#gexfCopyCountNodeIds", copyData.nodeIdList.length);
                    setBadge("#gexfCopyCountRows", copyData.featureRows.length);
                    setBadge("#gexfCopyCountNodes", copyData.nodeRows.length);
                    var subBadgeEl = this.copyMenuDiv.querySelector("#gexfCopyCountSubgraph");
                    if (subBadgeEl) {
                        var cNodes = copyData.chatNodeRows ? copyData.chatNodeRows.length : copyData.nodeRows.length;
                        var cEdges = copyData.chatInducedEdges ? copyData.chatInducedEdges.length : (copyData.inducedEdges ? copyData.inducedEdges.length : 0);
                        subBadgeEl.textContent = "(" + cNodes + "n, " + cEdges + "e)";
                    }

                    if (this._copyMenuAutoCloseTimer) {
                        clearTimeout(this._copyMenuAutoCloseTimer);
                    }
                    var targetBtn = button || (this.selectionActionBar._actions.CopySelection && this.selectionActionBar._actions.CopySelection.button);
                    popup.open({
                        popup: this.copyMenu,
                        around: targetBtn,
                        orient: ["before-centered", "above", "below"]
                    });
                    this._copyMenuAutoCloseTimer = setTimeout(lang.hitch(this, function() {
                        if (this.copyMenu) popup.close(this.copyMenu);
                    }), 4500);
                },
                false
            ],
            [
                "AskCopilot",
                "fa icon-commenting fa-2x",
                {
                    label: "COPILOT",
                    ignoreDataType: true,
                    multiple: true,
                    validTypes: ["*"],
                    max: 0,
                    tooltip: "Ask BV-BRC Copilot a question with the selected Synteny Subgraph context attached",
                    validContainerTypes: ["*"]
                },
                function(selection, container, button) {
                    this.openAskCopilotPopup(button);
                },
                false
            ],
            [
            "LabelSettings",
                "fa icon-tag fa-2x", 
                {
                    label: "LABELS",
                    persistent: true,
                    validTypes:["*"],
                    validContainerTypes:["*"],
                    tooltip: "Adjust Node Labels (Toggle On/Off, Non-Overlapping Layout, Leader Lines, Size & Zoom Threshold)",
                    ignoreDataType: true
                },
                function (selection) {
                    // 1. OPEN THE POPUP FIRST
                    popup.open({
                        popup: this.labelMenu,
                        around: this.selectionActionBar._actions.LabelSettings.button,
                        orient: ["above", "below"]
                    });
                    
                    // 2. SET THE VALUES AFTER IT IS OPEN (scoped to this.labelMenuDiv to avoid stale DOM ID collisions)
                    if (window.GexfJS && GexfJS.params && this.labelMenuDiv) {
                        var toggleInput = this.labelMenuDiv.querySelector('#gexfLabelToggle');
                        if (toggleInput) {
                            toggleInput.checked = (GexfJS.params.showNodeLabels !== false); 
                        }

                        var layoutSelect = this.labelMenuDiv.querySelector('#gexfLabelLayout');
                        var curLayout = GexfJS.params.labelLayoutMode || 'stagger';
                        if (layoutSelect) {
                            layoutSelect.value = curLayout;
                        }

                        var leadersInput = this.labelMenuDiv.querySelector('#gexfLabelLeaders');
                        if (leadersInput) {
                            leadersInput.checked = (GexfJS.params.showLabelLeaders !== false);
                            leadersInput.disabled = (curLayout === 'standard');
                        }
                        var leadersRow = this.labelMenuDiv.querySelector('#gexfLabelLeadersRow');
                        if (leadersRow) {
                            leadersRow.style.opacity = (curLayout === 'standard') ? '0.5' : '1.0';
                        }
                        
                        var sizeInput = this.labelMenuDiv.querySelector('#gexfLabelSize');
                        if (sizeInput) {
                            sizeInput.value = GexfJS.params.labelSizeFactor || 0.6;
                        }

                        var threshVal = (typeof GexfJS.params.textDisplayThreshold === "number" && !isNaN(GexfJS.params.textDisplayThreshold))
                            ? GexfJS.params.textDisplayThreshold
                            : 12;
                        var threshInput = this.labelMenuDiv.querySelector('#gexfLabelThreshold');
                        if (threshInput) {
                            threshInput.value = threshVal;
                        }
                        var threshSlider = this.labelMenuDiv.querySelector('#gexfLabelThresholdSlider');
                        if (threshSlider) {
                            threshSlider.value = threshVal;
                        }
                    }
                },
                true
            ]
        ],
        

        setupActions: function () {
            this.selectionActions.forEach(function (a) {
                this.selectionActionBar.addAction(a[0], a[1], a[2], lang.hitch(this, a[3]), a[4], a[5], a[6], a[7], a[8], a[9], a[10]);
            }, this);
        },

        updateLabelButtonState: function() {
            if (!this.selectionActionBar || !this.selectionActionBar._actions || !this.selectionActionBar._actions.LabelSettings) return;
            var btnNode = this.selectionActionBar._actions.LabelSettings.button;
            if (!btnNode) return;
            var isShown = !(window.GexfJS && GexfJS.params && GexfJS.params.showNodeLabels === false);
            domStyle.set(btnNode, {
                opacity: isShown ? "1.0" : "0.55"
            });
            query(".ActionButtonText", btnNode).forEach(function(node) {
                node.innerHTML = isShown ? "LABELS" : "LABELS OFF";
            });
        },

        postCreate: function(){
            this.inherited(arguments); // Calls BorderContainer postCreate

            // --- 1. Pinned Color Menu ---
            var colorMenuDiv = domConstruct.create("div", {
                innerHTML: '<div style="padding: 8px; display: flex; flex-direction: column; gap: 6px; white-space: nowrap;">' +
                           '<div style="display: flex; align-items: center;">' +
                           '<span style="margin-right: 8px; font-weight: bold;">Pin Label:</span>' +
                           '<input type="text" id="gexfPinNameInput" placeholder="Pin name..." style="width: 170px; padding: 3px 6px; border: 1px solid #ccc; border-radius: 3px;">' +
                           '</div>' +
                           '<div style="display: flex; align-items: center;">' +
                           '<span style="margin-right: 10px; font-weight: bold;">Node/Edge Color:</span>' + 
                           '<input type="color" id="gexfColorPicker" value="#ff0000" style="cursor: pointer; margin-right: 15px; width: 30px; height: 30px; padding: 0; border: 1px solid #ccc;">' +
                           '<button id="gexfColorApply" style="padding: 4px 10px; cursor: pointer; margin-right: 5px;">Apply</button>' +
                           '<button id="gexfColorCancel" style="padding: 4px 10px; cursor: pointer;">Close</button>' +
                           '</div>' +
                           '</div>'
            });
            this.colorMenuDiv = colorMenuDiv;
            this.colorMenu = new TooltipDialog({ content: colorMenuDiv });

            on(colorMenuDiv, "#gexfColorApply:click", lang.hitch(this, function() {
                var picker = colorMenuDiv.querySelector('#gexfColorPicker');
                var color = picker ? picker.value : '#ff0000';
                var nameInput = colorMenuDiv.querySelector('#gexfPinNameInput');
                var customName = (nameInput && nameInput.value) ? nameInput.value.trim() : null;
                if (this._editingPinName && window.GexfJS && GexfJS.params && GexfJS.params.userPins && GexfJS.params.userPins[this._editingPinName]) {
                    var origName = this._editingPinName;
                    var existingPin = GexfJS.params.userPins[origName];
                    var targetName = customName || origName;
                    if (targetName !== origName) {
                        delete GexfJS.params.userPins[origName];
                        if (GexfJS.params.activePinFilter && GexfJS.params.activePinFilter[origName]) {
                            delete GexfJS.params.activePinFilter[origName];
                            GexfJS.params.activePinFilter[targetName] = true;
                        }
                    }
                    GexfJS.params.userPins[targetName] = {
                        color: color,
                        elements: existingPin.elements
                    };
                    this._editingPinName = null;
                    this.setActiveColorLayer('pins');
                    var isSummaryView = Boolean(
                        GexfJS.params.currentNode === -1 &&
                        (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                    );
                    if (isSummaryView && this.itemDetailPanel.customDisplayNode) {
                        this.showDefaultSummary();
                    } else if (Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 0 && GexfJS.params.currentNode === -1) {
                        this.updateMultiNodeSelection(this.selection, this.multiSelectedNodeIndices, false, false, targetName, color);
                    }
                } else {
                    this._editingPinName = null;
                    this.applyColorToGraph(color, customName);
                }
                popup.close(this.colorMenu);
            }));

            // Explicit Close button handler
            on(colorMenuDiv, "#gexfColorCancel:click", lang.hitch(this, function() {
                this._editingPinName = null;
                popup.close(this.colorMenu);
            }));

            // --- 2. Combined Graph Visuals Menu (Background, Highlight, Edge Color, Heatmap Edges, Default Edge Weight, Label Color) ---
            var visualsMenuDiv = domConstruct.create("div", {
                innerHTML: '<div style="padding: 10px 12px; white-space: nowrap; font-size: 0.92em; min-width: 265px;">' +
                           '<div style="font-weight: bold; font-size: 1.02em; color: #334155; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; margin-bottom: 8px;">Graph Visuals</div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">' +
                           '<label for="gexfBgColorPicker" style="font-weight: 600; color: #333;">Background Color:</label>' +
                           '<div style="display: flex; align-items: center; gap: 6px;">' +
                           '<input type="color" id="gexfBgColorPicker" value="#ffffff" style="cursor: pointer; width: 28px; height: 24px; padding: 0; border: 1px solid #ccc; border-radius: 3px;">' +
                           '<button id="gexfBgColorReset" type="button" style="padding: 2px 7px; font-size: 0.85em; cursor: pointer;" title="Reset background to default gradient">Default</button>' +
                           '</div></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">' +
                           '<label for="gexfHlColorPicker" style="font-weight: 600; color: #333;">Highlight Color:</label>' +
                           '<div style="display: flex; align-items: center; gap: 6px;">' +
                           '<input type="color" id="gexfHlColorPicker" value="#d500f9" style="cursor: pointer; width: 28px; height: 24px; padding: 0; border: 1px solid #ccc; border-radius: 3px;">' +
                           '<button id="gexfHlColorReset" type="button" style="padding: 2px 7px; font-size: 0.85em; cursor: pointer;" title="Reset highlight color to default magenta (#d500f9)">Default</button>' +
                           '</div></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">' +
                           '<label for="gexfEdgeColorPicker" style="font-weight: 600; color: #333;">Edge Color:</label>' +
                           '<div style="display: flex; align-items: center; gap: 6px;">' +
                           '<input type="color" id="gexfEdgeColorPicker" value="#6e7681" style="cursor: pointer; width: 28px; height: 24px; padding: 0; border: 1px solid #ccc; border-radius: 3px;">' +
                           '<button id="gexfEdgeColorReset" type="button" style="padding: 2px 7px; font-size: 0.85em; cursor: pointer;" title="Reset default edge color">Default</button>' +
                           '</div></div>' +
                           '<div id="gexfHeatmapEdgesRow" style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;" title="Color edges by genome conservation (Grey -> Yellow -> Orange -> Red) when Core Conservation Heatmap is active">' +
                           '<label for="gexfHeatmapEdgesToggle" style="font-weight: 600; color: #333; cursor: pointer;">Heatmap Edges:</label>' +
                           '<label style="display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font-weight: 600; color: #475569;">' +
                           '<input type="checkbox" id="gexfHeatmapEdgesToggle" checked style="cursor: pointer; margin: 0;">' +
                           '<span>Conservation Edge Colors</span>' +
                           '</label></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;" title="Show outward-pointing arrowheads at edge ends indicating one-way vs. bidirectional syntenic flow across genomes">' +
                           '<label for="gexfEdgeArrowsToggle" style="font-weight: 600; color: #333; cursor: pointer;">Edge Direction Arrows:</label>' +
                           '<label style="display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font-weight: 600; color: #475569;">' +
                           '<input type="checkbox" id="gexfEdgeArrowsToggle" checked style="cursor: pointer; margin: 0;">' +
                           '<span>Outward End Arrows</span>' +
                           '</label></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;" title="Show or hide background edges that cross between major replicon blocks (Shortcut: Cmd/Ctrl+Click the bottom-left Edges button)">' +
                           '<label for="gexfCrossEdgesToggle" style="font-weight: 600; color: #333; cursor: pointer;">Cross-Replicon Edges:</label>' +
                           '<label style="display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font-weight: 600; color: #475569;">' +
                           '<input type="checkbox" id="gexfCrossEdgesToggle" checked style="cursor: pointer; margin: 0;">' +
                           '<span>Show Inter-Block Links</span>' +
                           '</label></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;" title="Fade/mask unmarked background nodes and edges when Specialty Gene highlights are active">' +
                           '<label for="gexfSpecMaskToggle" style="font-weight: 600; color: #333; cursor: pointer;">Specialty Gene Masking:</label>' +
                           '<label style="display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font-weight: 600; color: #475569;">' +
                           '<input type="checkbox" id="gexfSpecMaskToggle" checked style="cursor: pointer; margin: 0;">' +
                           '<span>Mask Background</span>' +
                           '</label></div>' +
                           '<div style="margin-bottom: 7px; display: flex; align-items: center; justify-content: space-between; gap: 10px;" title="Stroke width (px) for default graph edges">' +
                           '<label for="gexfEdgeWeightInput" style="font-weight: 600; color: #333;">Default Edge Weight:</label>' +
                           '<div style="display: flex; align-items: center; gap: 5px;">' +
                           '<input type="range" id="gexfEdgeWeightSlider" value="1.0" min="0.2" max="5.0" step="0.2" style="width: 75px; vertical-align: middle; cursor: pointer;">' +
                           '<input type="number" id="gexfEdgeWeightInput" value="1.0" min="0.2" max="8.0" step="0.2" style="width: 48px; text-align: center;">' +
                           '<button id="gexfEdgeWeightReset" type="button" style="padding: 2px 7px; font-size: 0.85em; cursor: pointer;" title="Reset edge weight to 1.0px">Default</button>' +
                           '</div></div>' +
                           '<div style="margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">' +
                           '<label for="gexfLblColorPicker" style="font-weight: 600; color: #333;">Label Color:</label>' +
                           '<div style="display: flex; align-items: center; gap: 6px;">' +
                           '<input type="color" id="gexfLblColorPicker" value="#000000" style="cursor: pointer; width: 28px; height: 24px; padding: 0; border: 1px solid #ccc; border-radius: 3px;">' +
                           '<button id="gexfLblColorReset" type="button" style="padding: 2px 7px; font-size: 0.85em; cursor: pointer;" title="Reset node label color to default">Default</button>' +
                           '</div></div>' +
                           '<div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #e2e8f0; padding-top: 8px;">' +
                           '<button id="gexfVisualsResetAll" type="button" style="padding: 4px 10px; cursor: pointer;">Reset All</button>' +
                           '<button id="gexfVisualsClose" type="button" style="padding: 4px 12px; cursor: pointer; font-weight: bold;">Close</button>' +
                           '</div></div>'
            });
            this.visualsMenuDiv = visualsMenuDiv;
            this.visualsMenu = new TooltipDialog({ content: visualsMenuDiv });

            var applyBgColor = lang.hitch(this, function(colorOrNull) {
                this.customBgColor = colorOrNull || null;
                var zc = document.getElementById('zonecentre');
                var oc = document.getElementById('overviewzone');
                if (this.customBgColor) {
                    if (zc) { domClass.remove(zc, 'gradient'); domStyle.set(zc, 'background', this.customBgColor); }
                    if (oc) { domClass.remove(oc, 'gradient'); domStyle.set(oc, 'background', this.customBgColor); }
                } else {
                    if (zc) { domStyle.set(zc, 'background', ''); domClass.add(zc, 'gradient'); }
                    if (oc) { domStyle.set(oc, 'background', ''); domClass.add(oc, 'gradient'); }
                }
            });

            var refreshHighlightVisuals = lang.hitch(this, function(colorOrNull) {
                this.customHlColor = colorOrNull || null;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.highlightColorOverride = this.customHlColor;
                    if (GexfJS.params.activePhenomenon && GexfJS.params.activePhenomenon !== 'block') {
                        this.applyPhenomenonLocusState(false);
                    }
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshEdgeColorVisuals = lang.hitch(this, function(colorOrNull) {
                this.customEdgeColor = colorOrNull || null;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.edgeColorOverride = this.customEdgeColor;
                    if (this.customEdgeColor) {
                        this.customHeatmapEdges = false;
                        GexfJS.params.heatmapEdges = false;
                        var hmEl = visualsMenuDiv.querySelector('#gexfHeatmapEdgesToggle');
                        if (hmEl) hmEl.checked = false;
                    }
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshHeatmapEdgesVisuals = lang.hitch(this, function(isEnabled) {
                var enabled = Boolean(isEnabled);
                this.customHeatmapEdges = enabled;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.heatmapEdges = enabled;
                    if (enabled) {
                        this.customEdgeColor = null;
                        GexfJS.params.edgeColorOverride = null;
                        var edgePicker = visualsMenuDiv.querySelector('#gexfEdgeColorPicker');
                        if (edgePicker) edgePicker.value = '#6e7681';
                    }
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshEdgeArrowsVisuals = lang.hitch(this, function(isEnabled) {
                var enabled = Boolean(isEnabled);
                this.customEdgeArrows = enabled;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.showEdgeArrows = enabled;
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshCrossEdgesVisuals = lang.hitch(this, function(showCross) {
                var hideCross = !Boolean(showCross);
                this.customHideCrossEdges = hideCross;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.hideCrossRepliconEdges = hideCross;
                    if (hideCross && !GexfJS.params.showEdges) {
                        GexfJS.params.showEdges = true;
                    }
                    if (window.updateButtonStates) window.updateButtonStates();
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshSpecMaskVisuals = lang.hitch(this, function(isEnabled) {
                var enabled = Boolean(isEnabled);
                this.customSpecialtyFade = enabled;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.specialtyFadeActive = enabled;
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                    var isSummaryView = Boolean(
                        GexfJS.params.currentNode === -1 &&
                        (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                    );
                    if (isSummaryView && this.itemDetailPanel && this.itemDetailPanel.customDisplayNode) {
                        this.showDefaultSummary();
                    }
                }
            });

            var refreshEdgeWeightVisuals = lang.hitch(this, function(weightVal) {
                var parsed = parseFloat(weightVal);
                var w = (!isNaN(parsed) && parsed > 0) ? parsed : 1.0;
                this.customEdgeWidth = w;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.defaultEdgeWidth = w;
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            var refreshLabelColorVisuals = lang.hitch(this, function(colorOrNull) {
                this.customLblColor = colorOrNull || null;
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.labelColorOverride = this.customLblColor;
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            });

            on(visualsMenuDiv, "#gexfBgColorPicker:input, #gexfBgColorPicker:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) applyBgColor(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfBgColorReset:click", lang.hitch(this, function() {
                var picker = visualsMenuDiv.querySelector('#gexfBgColorPicker');
                if (picker) picker.value = '#ffffff';
                applyBgColor(null);
            }));

            on(visualsMenuDiv, "#gexfHlColorPicker:input, #gexfHlColorPicker:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshHighlightVisuals(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfHlColorReset:click", lang.hitch(this, function() {
                var picker = visualsMenuDiv.querySelector('#gexfHlColorPicker');
                if (picker) picker.value = '#d500f9';
                refreshHighlightVisuals(null);
            }));

            on(visualsMenuDiv, "#gexfEdgeColorPicker:input, #gexfEdgeColorPicker:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshEdgeColorVisuals(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfEdgeColorReset:click", lang.hitch(this, function() {
                var picker = visualsMenuDiv.querySelector('#gexfEdgeColorPicker');
                if (picker) picker.value = '#6e7681';
                refreshEdgeColorVisuals(null);
            }));

            on(visualsMenuDiv, "#gexfHeatmapEdgesToggle:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshHeatmapEdgesVisuals(evt.target.checked);
            }));

            on(visualsMenuDiv, "#gexfEdgeArrowsToggle:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshEdgeArrowsVisuals(evt.target.checked);
            }));

            on(visualsMenuDiv, "#gexfCrossEdgesToggle:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshCrossEdgesVisuals(evt.target.checked);
            }));

            on(visualsMenuDiv, "#gexfSpecMaskToggle:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshSpecMaskVisuals(evt.target.checked);
            }));

            on(visualsMenuDiv, "#gexfEdgeWeightSlider:input, #gexfEdgeWeightSlider:change", lang.hitch(this, function(evt) {
                var numEl = visualsMenuDiv.querySelector('#gexfEdgeWeightInput');
                if (numEl && evt && evt.target) numEl.value = evt.target.value;
                if (evt && evt.target) refreshEdgeWeightVisuals(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfEdgeWeightInput:input, #gexfEdgeWeightInput:change", lang.hitch(this, function(evt) {
                var sliderEl = visualsMenuDiv.querySelector('#gexfEdgeWeightSlider');
                if (sliderEl && evt && evt.target) sliderEl.value = evt.target.value;
                if (evt && evt.target) refreshEdgeWeightVisuals(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfEdgeWeightReset:click", lang.hitch(this, function() {
                var sliderEl = visualsMenuDiv.querySelector('#gexfEdgeWeightSlider');
                var numEl = visualsMenuDiv.querySelector('#gexfEdgeWeightInput');
                if (sliderEl) sliderEl.value = 1.0;
                if (numEl) numEl.value = 1.0;
                refreshEdgeWeightVisuals(1.0);
            }));

            on(visualsMenuDiv, "#gexfLblColorPicker:input, #gexfLblColorPicker:change", lang.hitch(this, function(evt) {
                if (evt && evt.target) refreshLabelColorVisuals(evt.target.value);
            }));
            on(visualsMenuDiv, "#gexfLblColorReset:click", lang.hitch(this, function() {
                var picker = visualsMenuDiv.querySelector('#gexfLblColorPicker');
                if (picker) picker.value = '#000000';
                refreshLabelColorVisuals(null);
            }));

            on(visualsMenuDiv, "#gexfVisualsResetAll:click", lang.hitch(this, function() {
                var bgPicker = visualsMenuDiv.querySelector('#gexfBgColorPicker');
                var hlPicker = visualsMenuDiv.querySelector('#gexfHlColorPicker');
                var edgePicker = visualsMenuDiv.querySelector('#gexfEdgeColorPicker');
                var hmToggle = visualsMenuDiv.querySelector('#gexfHeatmapEdgesToggle');
                var arrowToggle = visualsMenuDiv.querySelector('#gexfEdgeArrowsToggle');
                var crossToggle = visualsMenuDiv.querySelector('#gexfCrossEdgesToggle');
                var specMaskToggle = visualsMenuDiv.querySelector('#gexfSpecMaskToggle');
                var ewSlider = visualsMenuDiv.querySelector('#gexfEdgeWeightSlider');
                var ewInput = visualsMenuDiv.querySelector('#gexfEdgeWeightInput');
                var lblPicker = visualsMenuDiv.querySelector('#gexfLblColorPicker');
                if (bgPicker) bgPicker.value = '#ffffff';
                if (hlPicker) hlPicker.value = '#d500f9';
                if (edgePicker) edgePicker.value = '#6e7681';
                if (hmToggle) hmToggle.checked = true;
                if (arrowToggle) arrowToggle.checked = true;
                if (crossToggle) crossToggle.checked = true;
                if (specMaskToggle) specMaskToggle.checked = true;
                if (ewSlider) ewSlider.value = 1.0;
                if (ewInput) ewInput.value = 1.0;
                if (lblPicker) lblPicker.value = '#000000';
                applyBgColor(null);
                refreshHighlightVisuals(null);
                refreshEdgeColorVisuals(null);
                refreshHeatmapEdgesVisuals(true);
                refreshEdgeArrowsVisuals(true);
                refreshCrossEdgesVisuals(true);
                refreshSpecMaskVisuals(true);
                refreshEdgeWeightVisuals(1.0);
                refreshLabelColorVisuals(null);
            }));

            on(visualsMenuDiv, "#gexfVisualsClose:click", lang.hitch(this, function() {
                popup.close(this.visualsMenu);
            }));

            // --- 3. Node Labels Menu ---
            var labelMenuDiv = domConstruct.create("div", {
                innerHTML: '<div style="padding: 10px 12px; white-space: nowrap; font-size: 0.92em; min-width: 265px;">' +
                           '<div style="font-weight: bold; font-size: 1.02em; color: #334155; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; margin-bottom: 8px;">Node Labels</div>' +
                           '<div style="margin-bottom: 7px;"><label style="cursor:pointer; font-weight:bold;"><input type="checkbox" id="gexfLabelToggle" checked style="vertical-align:middle; cursor:pointer;"> Show Node Labels</label></div>' +
                           '<div style="margin-bottom: 7px; display:flex; align-items:center; justify-content:space-between; gap:8px;" title="Choose how labels are positioned to prevent horizontal overlap">' +
                           '<label for="gexfLabelLayout" style="font-weight:600; color:#333;">Label Layout:</label>' +
                           '<select id="gexfLabelLayout" style="padding: 2px 6px; border: 1px solid #cbd5e1; border-radius: 4px; background: #fff; cursor: pointer;">' +
                           '<option value="stagger" selected>Vertical Stagger (Default)</option>' +
                           '<option value="standard">Centered on Node</option>' +
                           '<option value="vertical">Vertical Text (-90&deg;)</option>' +
                           '<option value="angled">Angled Text (-45&deg;)</option>' +
                           '</select>' +
                           '</div>' +
                           '<div id="gexfLabelLeadersRow" style="margin-bottom: 8px; padding-left: 4px; opacity: 1.0;" title="Draw subtle dashed leader lines connecting displaced labels back to their nodes (can be unchecked to reduce visual clutter)">' +
                           '<label style="cursor:pointer;"><input type="checkbox" id="gexfLabelLeaders" checked style="vertical-align:middle; cursor:pointer;"> Show Leader Lines <span style="font-size:0.84em; color:#64748b;">(when offset)</span></label>' +
                           '</div>' +
                           '<div style="margin-bottom: 6px; display:flex; align-items:center; justify-content:space-between; gap:8px;">' +
                           '<label for="gexfLabelSize">Text Size Multiplier:</label>' +
                           '<input type="number" id="gexfLabelSize" value="0.6" step="0.1" min="0.2" max="5.0" style="width: 55px; text-align:center;">' +
                           '</div>' +
                           '<div style="margin-bottom: 3px; display:flex; align-items:center; justify-content:space-between; gap:8px;" title="Minimum rendered node radius (px) required before labels appear when zooming">' +
                           '<label for="gexfLabelThreshold">Zoom Threshold (px):</label>' +
                           '<div style="display:flex; align-items:center; gap:5px;">' +
                           '<input type="range" id="gexfLabelThresholdSlider" value="12" min="0" max="40" step="1" style="width: 80px; vertical-align:middle; cursor:pointer;">' +
                           '<input type="number" id="gexfLabelThreshold" value="12" step="1" min="0" max="50" style="width: 48px; text-align:center;">' +
                           '</div>' +
                           '</div>' +
                           '<div style="margin-bottom: 8px; font-size: 0.8em; color: #666;">Lower = show when zoomed out &middot; Higher = zoom in closer</div>' +
                           '<div style="text-align:right; border-top: 1px solid #e2e8f0; padding-top: 7px;">' +
                           '<button id="gexfLabelApply" style="padding: 4px 10px; cursor: pointer; margin-right: 5px;">Apply</button>' +
                           '<button id="gexfLabelCancel" style="padding: 4px 10px; cursor: pointer;">Close</button>' +
                           '</div></div>'
            });
            this.labelMenuDiv = labelMenuDiv;
            this.labelMenu = new TooltipDialog({ content: labelMenuDiv });

            var syncLabelSettingsToGraph = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                var toggleEl = labelMenuDiv.querySelector('#gexfLabelToggle');
                var layoutEl = labelMenuDiv.querySelector('#gexfLabelLayout');
                var leadersEl = labelMenuDiv.querySelector('#gexfLabelLeaders');
                var leadersRowEl = labelMenuDiv.querySelector('#gexfLabelLeadersRow');
                var sizeEl = labelMenuDiv.querySelector('#gexfLabelSize');
                var threshEl = labelMenuDiv.querySelector('#gexfLabelThreshold');

                var showLabels = toggleEl ? Boolean(toggleEl.checked) : true;
                var layoutMode = (layoutEl && layoutEl.value) ? layoutEl.value : 'stagger';
                var showLeaders = leadersEl ? Boolean(leadersEl.checked) : true;
                var parsedSize = sizeEl ? parseFloat(sizeEl.value) : 0.6;
                var labelSize = (!isNaN(parsedSize) && parsedSize > 0) ? parsedSize : 0.6;
                var parsedThresh = threshEl ? parseFloat(threshEl.value) : 12;
                var labelThresh = (!isNaN(parsedThresh) && parsedThresh >= 0) ? parsedThresh : 12;

                if (leadersEl) {
                    leadersEl.disabled = (layoutMode === 'standard');
                }
                if (leadersRowEl) {
                    leadersRowEl.style.opacity = (layoutMode === 'standard') ? '0.5' : '1.0';
                }

                GexfJS.params.showNodeLabels = showLabels;
                GexfJS.params.labelLayoutMode = layoutMode;
                GexfJS.params.showLabelLeaders = showLeaders;
                GexfJS.params.labelSizeFactor = labelSize;
                GexfJS.params.textDisplayThreshold = labelThresh;

                this.updateLabelButtonState();
                if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
            });

            on(labelMenuDiv, "#gexfLabelToggle:change", lang.hitch(this, function() {
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelLayout:change", lang.hitch(this, function() {
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelLeaders:change", lang.hitch(this, function() {
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelSize:input, #gexfLabelSize:change", lang.hitch(this, function() {
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelThresholdSlider:input, #gexfLabelThresholdSlider:change", lang.hitch(this, function(evt) {
                var threshEl = labelMenuDiv.querySelector('#gexfLabelThreshold');
                if (threshEl && evt && evt.target) {
                    threshEl.value = evt.target.value;
                }
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelThreshold:input, #gexfLabelThreshold:change", lang.hitch(this, function(evt) {
                var sliderEl = labelMenuDiv.querySelector('#gexfLabelThresholdSlider');
                if (sliderEl && evt && evt.target) {
                    sliderEl.value = evt.target.value;
                }
                syncLabelSettingsToGraph();
            }));

            on(labelMenuDiv, "#gexfLabelApply:click", lang.hitch(this, function() {
                syncLabelSettingsToGraph();
                popup.close(this.labelMenu);
            }));

            // Close Button Logic
            on(labelMenuDiv, "#gexfLabelCancel:click", lang.hitch(this, function() {
                popup.close(this.labelMenu);
            }));

            // --- 4. Copy Selection Menu (matches BV-BRC CopyTooltipDialog styling) ---
            var copyRowStyle = 'padding: 5px 10px; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 14px; font-size: 0.92em; border-radius: 2px;';
            var copyBadgeStyle = 'color: #64748b; font-size: 0.88em; font-weight: normal;';
            var copyMenuDiv = domConstruct.create("div", {
                innerHTML: '<div style="min-width: 270px; white-space: nowrap; font-family: inherit;">' +
                           '<div id="gexfCopyHeader" style="background: #09456f; color: #fff; margin: 0; padding: 5px 10px; text-align: center; font-weight: bold; font-size: 0.92em;">Copy Selection as...</div>' +
                           '<label id="gexfCopyCsvRow" style="display: flex; align-items: center; gap: 6px; padding: 5px 10px; background: #f8fafc; border-bottom: 1px solid #cbd5e1; margin-bottom: 3px; font-size: 0.86em; color: #334155; cursor: pointer; user-select: none;" title="When checked, copies Lists as comma-separated values (single line) and Tables as RFC 4180 CSV instead of newline / tab-separated">' +
                               '<input type="checkbox" id="gexfCopyAsCsv" style="margin: 0; cursor: pointer;">' +
                               '<span>Copy lists &amp; tables as <b>CSV</b></span>' +
                           '</label>' +
                           '<div class="wsActionTooltip" data-copy-mode="family_ids" style="' + copyRowStyle + '" title="Copy unique Family IDs (e.g. PGF / PLF)"><span>Family ID List</span><span id="gexfCopyCountFam" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="function_descs" style="' + copyRowStyle + '" title="Copy unique Function Descriptions"><span>Function Description List</span><span id="gexfCopyCountFunc" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="feature_ids" style="' + copyRowStyle + '" title="Copy all Feature IDs (BV-BRC / PATRIC IDs)"><span>Feature ID List</span><span id="gexfCopyCountFeat" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="genome_ids" style="' + copyRowStyle + '" title="Copy unique Genome IDs in selection"><span>Genome ID List</span><span id="gexfCopyCountGenomes" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="sequence_ids" style="' + copyRowStyle + '" title="Copy unique Sequence / Contig IDs in selection"><span>Sequence ID List</span><span id="gexfCopyCountSeqs" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="node_ids" style="' + copyRowStyle + '" title="Copy selected Graph Node IDs"><span>Node ID List</span><span id="gexfCopyCountNodeIds" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div style="border-top: 1px solid #cbd5e1; margin: 4px 4px;"></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="table_core_w_header" style="' + copyRowStyle + '" title="Copy 3-column table: Feature ID, Family ID, Function Description (with header row)"><span>Table: Feature, Family &amp; Function (with headers)</span><span id="gexfCopyCountRows" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="table_core_wo_header" style="' + copyRowStyle + '" title="Copy 3-column table: Feature ID, Family ID, Function Description (without header row)"><span>Table: Feature, Family &amp; Function (without headers)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="table_full_w_header" style="' + copyRowStyle + '" title="Copy full feature table including Gene, Genome ID, Genome Name, Contig ID, and Node ID"><span>Table: All Feature Columns (with headers)</span></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="table_nodes_w_header" style="' + copyRowStyle + '" title="Copy 1-row-per-node summary table: Node ID, Family ID, Function Description, Genomes, Features, Feature IDs"><span>Table: Node Summary (with headers)</span><span id="gexfCopyCountNodes" style="' + copyBadgeStyle + '">(0)</span></div>' +
                           '<div style="border-top: 1px solid #cbd5e1; margin: 4px 4px;"></div>' +
                           '<div class="wsActionTooltip" data-copy-mode="subgraph_chat" style="' + copyRowStyle + '" title="Copy compact LLM-ready Markdown synteny subgraph with node annotations and collapsed directed/bidirectional path topology"><span>Subgraph (chat fmt)</span><span id="gexfCopyCountSubgraph" style="' + copyBadgeStyle + '">(0n, 0e)</span></div>' +
                           '</div>'
            });
            this.copyMenuDiv = copyMenuDiv;
            this.copyMenu = new TooltipDialog({
                content: copyMenuDiv,
                onMouseEnter: lang.hitch(this, function() {
                    if (this._copyMenuAutoCloseTimer) {
                        clearTimeout(this._copyMenuAutoCloseTimer);
                        this._copyMenuAutoCloseTimer = null;
                    }
                }),
                onMouseLeave: lang.hitch(this, function() {
                    if (this.copyMenu) popup.close(this.copyMenu);
                })
            });

            on(copyMenuDiv, "click", lang.hitch(this, function(evt) {
                if (this._copyMenuAutoCloseTimer) {
                    clearTimeout(this._copyMenuAutoCloseTimer);
                    this._copyMenuAutoCloseTimer = null;
                }
                var el = evt && evt.target;
                while (el && el !== copyMenuDiv && (!el.getAttribute || !el.getAttribute("data-copy-mode"))) {
                    el = el.parentNode;
                }
                var mode = (el && el.getAttribute) ? el.getAttribute("data-copy-mode") : null;
                if (mode) {
                    this.executeGraphCopy(mode);
                    popup.close(this.copyMenu);
                }
            }));

            // --- 5. Ask Copilot Prompt Popup (attaches Subgraph chat context file & opens BV-BRC Copilot chat window) ---
            var chipStyle = 'padding: 2px 8px; font-size: 11px; background: #f1f5f9; color: #1e3a8a; border: 1px solid #cbd5e1; border-radius: 11px; cursor: pointer; white-space: nowrap;';
            var copilotMenuDiv = domConstruct.create("div", {
                innerHTML:
                    '<div style="width: 385px; max-width: 88vw; font-family: inherit; white-space: normal;">' +
                        '<div style="background: #09456f; color: #fff; padding: 6px 10px; display: flex; align-items: center; justify-content: space-between; border-radius: 3px 3px 0 0;">' +
                            '<span style="font-weight: 700; font-size: 0.94em;"><i class="fa icon-commenting" style="margin-right: 6px; color: #fff;"></i>Ask BV-BRC Copilot</span>' +
                            '<a href="javascript:void(0)" id="gexfCopilotCloseX" style="color: #e2e8f0; text-decoration: none; font-weight: bold; font-size: 14px; line-height: 1;" title="Close">&times;</a>' +
                        '</div>' +
                        '<div style="padding: 9px 10px 8px 10px; display: flex; flex-direction: column; gap: 7px; background: #fff;">' +
                            '<div id="gexfCopilotCtxBadge" style="font-size: 11.5px; color: #0c4a6e; background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 4px; padding: 5px 8px; line-height: 1.38;">' +
                                'Attaching selected synteny subgraph context' +
                            '</div>' +
                            '<div id="gexfCopilotChipsRow" style="display: flex; flex-wrap: wrap; gap: 4px;">' +
                                '<button type="button" class="gexf-copilot-chip" data-prompt="What is the biological function and operon or pathway organization of these connected genes?" style="' + chipStyle + '" title="Insert starter question">Operon &amp; function</button>' +
                                '<button type="button" class="gexf-copilot-chip" data-prompt="Explain the branching topology, structural variation, and strain/genome differences in this synteny subgraph." style="' + chipStyle + '" title="Insert starter question">Topology &amp; strain diffs</button>' +
                                '<button type="button" class="gexf-copilot-chip" data-prompt="Are any mobile elements, resistance determinants, or virulence factors implicated in this locus, and how are they arranged?" style="' + chipStyle + '" title="Insert starter question">Mobile / AMR / VF</button>' +
                            '</div>' +
                            '<textarea id="gexfCopilotQuestionInput" rows="3" placeholder="Type your question about this selection... (Enter to ask, Shift+Enter for newline)" style="width: 100%; box-sizing: border-box; padding: 6px 8px; font-size: 12.5px; line-height: 1.4; font-family: inherit; border: 1px solid #94a3b8; border-radius: 4px; resize: vertical; min-height: 62px;"></textarea>' +
                            '<details id="gexfCopilotPreviewDetails" style="font-size: 11px; color: #475569; border: 1px solid #e2e8f0; border-radius: 4px; background: #f8fafc; padding: 3px 7px;">' +
                                '<summary id="gexfCopilotPreviewSummary" style="cursor: pointer; font-weight: 600; outline: none; user-select: none;">Preview attached graph context</summary>' +
                                '<pre id="gexfCopilotPreviewPre" style="margin: 5px 0 3px 0; max-height: 140px; overflow: auto; font-size: 10.5px; line-height: 1.35; white-space: pre-wrap; word-break: break-word; color: #1e293b;"></pre>' +
                            '</details>' +
                            '<div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 2px;">' +
                                '<label style="font-size: 11.5px; color: #334155; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none;" title="Create a fresh Copilot chat session before sending instead of continuing the active session">' +
                                    '<input type="checkbox" id="gexfCopilotNewSession" style="margin: 0; cursor: pointer;"> Start in new chat' +
                                '</label>' +
                                '<div style="display: inline-flex; align-items: center; gap: 6px;">' +
                                    '<button type="button" id="gexfCopilotCancelBtn" style="padding: 4px 10px; font-size: 12px; background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; border-radius: 4px; cursor: pointer;">Cancel</button>' +
                                    '<button type="button" id="gexfCopilotSendBtn" style="padding: 4px 12px; font-size: 12px; font-weight: 700; background: #007bff; color: #fff; border: 1px solid #0062cc; border-radius: 4px; cursor: pointer;">Ask Copilot &#10148;</button>' +
                                '</div>' +
                            '</div>' +
                        '</div>' +
                    '</div>'
            });
            this.copilotMenuDiv = copilotMenuDiv;
            this.copilotMenu = new TooltipDialog({
                content: copilotMenuDiv
            });

            on(copilotMenuDiv, "click", lang.hitch(this, function(evt) {
                var t = evt && evt.target;
                if (!t) return;
                if (t.id === "gexfCopilotCloseX" || t.id === "gexfCopilotCancelBtn") {
                    evt.preventDefault();
                    this.closeAskCopilotPopup();
                    return;
                }
                if (t.id === "gexfCopilotSendBtn") {
                    evt.preventDefault();
                    this.submitAskCopilotFromPopup();
                    return;
                }
                var chipEl = t;
                while (chipEl && chipEl !== copilotMenuDiv && (!chipEl.getAttribute || !chipEl.getAttribute("data-prompt"))) {
                    chipEl = chipEl.parentNode;
                }
                var chipPrompt = (chipEl && chipEl.getAttribute) ? chipEl.getAttribute("data-prompt") : null;
                if (chipPrompt) {
                    evt.preventDefault();
                    var qInput = copilotMenuDiv.querySelector("#gexfCopilotQuestionInput");
                    if (qInput) {
                        var existing = (qInput.value || "").trim();
                        qInput.value = existing ? (existing + " " + chipPrompt) : chipPrompt;
                        qInput.focus();
                    }
                }
            }));

            var copilotTextarea = copilotMenuDiv.querySelector("#gexfCopilotQuestionInput");
            if (copilotTextarea) {
                on(copilotTextarea, "keydown", lang.hitch(this, function(evt) {
                    if (evt.key === "Escape" || evt.keyCode === 27) {
                        evt.preventDefault();
                        evt.stopPropagation();
                        this.closeAskCopilotPopup();
                    } else if ((evt.key === "Enter" || evt.keyCode === 13) && (!evt.shiftKey || evt.metaKey || evt.ctrlKey)) {
                        evt.preventDefault();
                        evt.stopPropagation();
                        this.submitAskCopilotFromPopup();
                    }
                }));
            }
            

            // 0. Create the Left Pane (Coordinated Phylogenetic Tree — starts closed; opened via ActionBar TREE button)
            this.treePane = new ContentPane({
                region: "left",
                splitter: true,
                layoutPriority: 1,
                style: "width:300px; padding:0; overflow:hidden; border-right:1px solid #cbd5e1; background:#fff;"
            });

            // 1. Create the Center Pane (The Graph)
            this.viewerPane = new ContentPane({
                region: "center",
                content: this.graphTemplateString,
                style: "padding:0; overflow:hidden;"
            });
            this.addChild(this.viewerPane);

            // 2. Create the Right Pane (ActionBar)
            this.selectionActionBar = new ActionBar({
                region: "right",
                layoutPriority: 2,
                style: "width:56px; text-align:center; overflow-y:auto; overflow-x:hidden;",
                splitter: false,
                currentContainerWidget: this
            });
            this.addChild(this.selectionActionBar);

            // 3. Create the Right Pane (ItemDetailPanel)
            this.itemDetailPanel = new ItemDetailPanel({
                region: "right",
                style: "width:300px",
                splitter: true,
                layoutPriority: 1,
                containerWidget: this
            });
            this.addChild(this.itemDetailPanel);
            // 1. Add a unique class to our specific ItemDetailPanel's DOM node
            domClass.add(this.itemDetailPanel.domNode, "gexf-custom-idp");
            
            // 2. Create a style element
            var styleNode = document.createElement('style');
            styleNode.type = 'text/css';
            
            // 3. Write a rule that ONLY targets .noItemSelection inside our unique class
            var cssRule = ".gexf-custom-idp .noItemSelection { display: none !important; }";
            
            // 4. Safely append it
            if (styleNode.styleSheet) {
                styleNode.styleSheet.cssText = cssRule; // IE support
            } else {
                styleNode.appendChild(document.createTextNode(cssRule)); // Modern browsers
            }
            
            // 5. Inject directly into the document <head> so Dojo can't strip it
            document.getElementsByTagName('head')[0].appendChild(styleNode);

            this.setupActions();
            this.watch("state", lang.hitch(this, "onSetState"));
        },

        resolveNodeIndexById: function(nid) {
            if (!window.GexfJS || !GexfJS.graph || !Array.isArray(GexfJS.graph.nodeList)) return -1;
            var key = String(nid);
            if (!this._nodeIdxByIdMap || this._nodeIdxByIdMapLen !== GexfJS.graph.nodeList.length) {
                var m = {};
                GexfJS.graph.nodeList.forEach(function(n, i) {
                    if (n && n.id != null) m[String(n.id)] = i;
                });
                this._nodeIdxByIdMap = m;
                this._nodeIdxByIdMapLen = GexfJS.graph.nodeList.length;
            }
            return (typeof this._nodeIdxByIdMap[key] === "number") ? this._nodeIdxByIdMap[key] : -1;
        },

        getActiveVisitCardInfo: function() {
            if (!window.GexfJS || !GexfJS.params || !GexfJS.graph) return null;
            var params = GexfJS.params;

            // Manual single-node or multi-node selections and explicit tree highlights manage their own selection
            if (typeof params.currentNode === "number" && params.currentNode >= 0) return null;
            if (Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 0) return null;
            if (Array.isArray(this._activeTreeCladeGenomes) && this._activeTreeCladeGenomes.length > 0) return null;

            var phenomLoci = Array.isArray(params.phenomenonLoci) ? params.phenomenonLoci : [];
            var phenomIdx = (params.activePhenomenon && typeof params.activeLocusIndex === "number") ? params.activeLocusIndex : -1;
            var isSinglePhenom = (phenomIdx >= 0 && phenomIdx < phenomLoci.length);

            var specLoci = Array.isArray(params.specialtyLoci) ? params.specialtyLoci : [];
            var specIdx = (typeof params.activeSpecialtyLocusIndex === "number") ? params.activeSpecialtyLocusIndex : -1;
            var isSingleSpec = (!isSinglePhenom && specIdx >= 0 && specIdx < specLoci.length);

            // 1. Focused Single Graph Annotation Locus Card
            if (isSinglePhenom) {
                var pLoc = phenomLoci[phenomIdx];
                var siteIdx = (typeof params.activeRemoteSiteIndex === "number") ? params.activeRemoteSiteIndex : -1;
                var useRemoteSite = Boolean(pLoc.remoteSites && siteIdx >= 0 && siteIdx < pLoc.remoteSites.length);
                var pFocal = useRemoteSite ? (pLoc.remoteSites[siteIdx].focalNodeIds || []) : (pLoc.focalNodeIds || []);
                var pAnchors = useRemoteSite ? (pLoc.remoteSites[siteIdx].anchorNodeIds || []) : (pLoc.anchorNodeIds || []);
                if (pFocal.length > 0) {
                    return {
                        kind: "phenomenon_locus",
                        nodeIds: pFocal.slice(),
                        anchorIds: pAnchors.slice(),
                        label: params.currentHighlightName || ("Locus #" + (phenomIdx + 1))
                    };
                }
            }

            // 2. Focused Single Specialty Gene Locus Card
            if (isSingleSpec) {
                var sLoc = specLoci[specIdx];
                var sFocal = (sLoc && sLoc.focalNodeIds) ? sLoc.focalNodeIds : [];
                if (sFocal.length > 0) {
                    return {
                        kind: "specialty_locus",
                        nodeIds: sFocal.slice(),
                        anchorIds: (sLoc.anchorNodeIds || []).slice(),
                        label: "Specialty Locus #" + (specIdx + 1) + (sLoc.catBadge ? (" [" + sLoc.catBadge + "]") : "")
                    };
                }
            }

            // 3. Global Graph Annotation Card vs. Global Specialty Genes Card
            var activeNodeKeys = params.activeNodes ? Object.keys(params.activeNodes) : [];
            var hasGlobalPhenom = Boolean(params.activePhenomenon && activeNodeKeys.length > 0);

            var specMarkerIds = params.specialtyNodeMarkers ? Object.keys(params.specialtyNodeMarkers) : [];
            var hasGlobalSpec = (specMarkerIds.length > 0);
            var buildGlobalSpecLabel = lang.hitch(this, function() {
                var activeCats = params.activeSpecialtyCategories || {};
                var meta = this.getSpecialtyCategoryMeta ? this.getSpecialtyCategoryMeta() : [];
                var tags = meta.filter(function(m) { return Boolean(activeCats[m.property]); }).map(function(m) { return m.tag; });
                return tags.length > 0 ? ("Specialty Genes [" + tags.join(" + ") + "]") : "Specialty Genes";
            });

            if (hasGlobalPhenom && hasGlobalSpec) {
                if (this._lastActiveVisitCard === "specialty") {
                    return {
                        kind: "specialty_global",
                        nodeIds: specMarkerIds,
                        anchorIds: [],
                        label: buildGlobalSpecLabel()
                    };
                }
                return {
                    kind: "phenomenon_global",
                    nodeIds: activeNodeKeys,
                    anchorIds: [],
                    label: params.currentHighlightName || "Graph Annotation"
                };
            }
            if (hasGlobalPhenom) {
                return {
                    kind: "phenomenon_global",
                    nodeIds: activeNodeKeys,
                    anchorIds: [],
                    label: params.currentHighlightName || "Graph Annotation"
                };
            }
            if (hasGlobalSpec) {
                return {
                    kind: "specialty_global",
                    nodeIds: specMarkerIds,
                    anchorIds: [],
                    label: buildGlobalSpecLabel()
                };
            }

            // 4. Syntenic Block or other Summary Highlight with activeNodes
            if (activeNodeKeys.length > 0) {
                return {
                    kind: "summary_highlight",
                    nodeIds: activeNodeKeys,
                    anchorIds: [],
                    label: params.currentHighlightName || "Highlighted Selection"
                };
            }

            return null;
        },

        syncVisitCardActionBarSelection: function() {
            if (!window.GexfJS || !GexfJS.params || !GexfJS.graph) return;
            if (!this._featureRecordCache) this._featureRecordCache = {};

            // 1. Tree Clade / Selection Highlight takes precedence when active on Summary view
            var hasTreeHighlight = Boolean(
                GexfJS.params.path_active ||
                (GexfJS.params.activeNodes && Object.keys(GexfJS.params.activeNodes).length > 0)
            );
            if (hasTreeHighlight && Array.isArray(this._activeTreeCladeGenomes) && this._activeTreeCladeGenomes.length > 0) {
                this._visitSelectionReqSeq = (this._visitSelectionReqSeq || 0) + 1;
                this.containerType = "genome_data";
                this.selection = this._activeTreeCladeGenomes.map(lang.hitch(this, function(gid) {
                    return {
                        genome_id: gid,
                        genome_name: (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid
                    };
                }));
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("currentContainerType", this.containerType);
                    this.selectionActionBar.set("selection", this.selection);
                }
                return;
            }

            // 2. Active Graph Annotation or Specialty Genes Visit Card (or Block Highlight)
            var visitInfo = this.getActiveVisitCardInfo();
            if (!visitInfo || !Array.isArray(visitInfo.nodeIds) || visitInfo.nodeIds.length === 0) {
                this._visitSelectionReqSeq = (this._visitSelectionReqSeq || 0) + 1;
                this.selection = [];
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("selection", []);
                }
                return;
            }

            var featAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value["features"] : null;
            var specByPatric = (this.specialtyGeneData && this.specialtyGeneData.byPatricId) ? this.specialtyGeneData.byPatricId : {};
            var cache = this._featureRecordCache;

            var records = [];
            var seenFid = {};
            var missingPatricIds = [];
            var pureGenomeIds = [];
            var seenGid = {};

            visitInfo.nodeIds.forEach(lang.hitch(this, function(nid) {
                var idx = this.resolveNodeIndexById(nid);
                var node = (idx >= 0) ? GexfJS.graph.nodeList[idx] : null;
                if (!node) return;

                var fMap = node.featureMap || null;
                if (!fMap && featAttrId !== null && typeof featAttrId !== "undefined" && node.attributes && node.attributes[featAttrId]) {
                    try {
                        fMap = JSON.parse(String(node.attributes[featAttrId]).replace(/""/g, '"'));
                        node.featureMap = fMap;
                    } catch (e) {
                        fMap = null;
                    }
                }

                var hasFeats = false;
                if (fMap && typeof fMap === "object") {
                    Object.keys(fMap).forEach(lang.hitch(this, function(gid) {
                        if (gid === "info" || gid === "md5" || gid === "start" || gid === "end") return;
                        var contigs = fMap[gid];
                        if (!contigs || typeof contigs !== "object") return;
                        seenGid[gid] = true;
                        var gName = (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid;
                        Object.keys(contigs).forEach(function(cid) {
                            var feats = contigs[cid];
                            if (!Array.isArray(feats)) return;
                            feats.forEach(function(rawFid) {
                                var cleanFid = String(rawFid).replace(/"/g, "").trim();
                                if (!cleanFid) return;
                                hasFeats = true;
                                if (seenFid[cleanFid]) return;
                                seenFid[cleanFid] = true;

                                var cached = cache[cleanFid];
                                var spRec = (!cached && specByPatric[cleanFid] && specByPatric[cleanFid][0]) ? specByPatric[cleanFid][0] : null;
                                var resolvedFid = (cached && cached.feature_id)
                                    ? cached.feature_id
                                    : ((spRec && spRec.feature_id) ? spRec.feature_id : cleanFid);

                                if (!cached && String(resolvedFid).indexOf("fig|") === 0) {
                                    missingPatricIds.push(cleanFid);
                                }

                                records.push({
                                    feature_id: resolvedFid,
                                    patric_id: cleanFid,
                                    genome_id: (cached && cached.genome_id) || (spRec && spRec.genome_id) || gid,
                                    genome_name: (cached && cached.genome_name) || gName,
                                    product: (cached && cached.product) || (spRec && spRec.product) || "",
                                    gene: (cached && cached.gene) || (spRec && spRec.gene) || "",
                                    contig_id: cid,
                                    node_id: node.id,
                                    node_label: node.label || node.id
                                });
                            });
                        });
                    }));
                }

                if (!hasFeats && node.genomes) {
                    Object.keys(node.genomes).forEach(function(gid) {
                        if (!seenGid[gid]) {
                            seenGid[gid] = true;
                            pureGenomeIds.push(gid);
                        }
                    });
                }
            }));

            var reqToken = (this._visitSelectionReqSeq = (this._visitSelectionReqSeq || 0) + 1);

            if (records.length > 0) {
                this.containerType = "feature_data";
                this.selection = records;
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("currentContainerType", this.containerType);
                    this.selectionActionBar.set("selection", this.selection);
                }

                if (missingPatricIds.length > 0) {
                    var MAX_QUERY_FEATURES = 2500;
                    var queryIds = missingPatricIds.slice(0, MAX_QUERY_FEATURES);
                    var url = PathJoin(this.getDataAPI(), "genome_feature");
                    var queryStr = "in(patric_id,(" + queryIds.map(encodeURIComponent).join(",") + "))&select(feature_id,patric_id,genome_id,genome_name,product,gene,refseq_locus_tag)&limit(25000)";
                    xhr.post(url, {
                        headers: {
                            accept: "application/json",
                            "X-Requested-With": null,
                            Authorization: authHeader()
                        },
                        handleAs: "json",
                        data: queryStr
                    }).then(lang.hitch(this, function(apiRecords) {
                        (apiRecords || []).forEach(function(rec) {
                            if (rec && rec.patric_id) {
                                cache[String(rec.patric_id).trim()] = rec;
                            }
                        });
                        if (this._visitSelectionReqSeq !== reqToken) return;
                        var enriched = records.map(function(fb) {
                            var hit = cache[fb.patric_id];
                            if (!hit) return fb;
                            return lang.mixin({}, fb, hit, {
                                feature_id: hit.feature_id || fb.feature_id,
                                patric_id: hit.patric_id || fb.patric_id,
                                genome_id: hit.genome_id || fb.genome_id,
                                genome_name: hit.genome_name || fb.genome_name
                            });
                        });
                        this.selection = enriched;
                        if (this.selectionActionBar) {
                            this.selectionActionBar.set("currentContainerType", this.containerType);
                            this.selectionActionBar.set("selection", this.selection);
                        }
                    }), function() {});
                }
            } else if (pureGenomeIds.length > 0) {
                this.containerType = "genome_data";
                this.selection = pureGenomeIds.map(lang.hitch(this, function(gid) {
                    return {
                        genome_id: gid,
                        genome_name: (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid
                    };
                }));
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("currentContainerType", this.containerType);
                    this.selectionActionBar.set("selection", this.selection);
                }
            } else {
                this.selection = [];
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("selection", []);
                }
            }
        },

        getCopySelectionData: function() {
            var empty = {
                familyList: [],
                functionList: [],
                featureIdList: [],
                genomeIdList: [],
                sequenceIdList: [],
                nodeIdList: [],
                featureRows: [],
                nodeRows: [],
                inducedEdges: [],
                chatNodeRows: [],
                chatInducedEdges: []
            };
            if (!window.GexfJS || !GexfJS.graph || !Array.isArray(GexfJS.graph.nodeList)) {
                return empty;
            }

            var cleanCell = function(val) {
                return String(val == null ? "" : val).replace(/[\t\r\n]+/g, " ").trim();
            };

            var indices = [];
            var seenIdx = {};
            var pushIdx = function(idx) {
                if (typeof idx === "number" && idx >= 0 && idx < GexfJS.graph.nodeList.length && !seenIdx[idx]) {
                    seenIdx[idx] = true;
                    indices.push(idx);
                }
            };

            var isPathDerivedSelection = false;
            var activeVisitInfo = null;
            if (Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 0) {
                this.multiSelectedNodeIndices.forEach(pushIdx);
            } else if (GexfJS.params && typeof GexfJS.params.currentNode === "number" && GexfJS.params.currentNode >= 0) {
                pushIdx(GexfJS.params.currentNode);
            } else {
                activeVisitInfo = this.getActiveVisitCardInfo ? this.getActiveVisitCardInfo() : null;
                if (activeVisitInfo && Array.isArray(activeVisitInfo.nodeIds) && activeVisitInfo.nodeIds.length > 0) {
                    isPathDerivedSelection = (activeVisitInfo.kind !== "specialty_global");
                    activeVisitInfo.nodeIds.forEach(lang.hitch(this, function(nid) {
                        var found = this.resolveNodeIndexById(nid);
                        if (found >= 0) pushIdx(found);
                    }));
                } else if (GexfJS.params && GexfJS.params.activeNodes) {
                    isPathDerivedSelection = true;
                    Object.keys(GexfJS.params.activeNodes).forEach(lang.hitch(this, function(nid) {
                        var found = this.resolveNodeIndexById(nid);
                        if (found >= 0) pushIdx(found);
                    }));
                }
            }

            var apiByFid = {};
            if (this._featureRecordCache) {
                Object.keys(this._featureRecordCache).forEach(lang.hitch(this, function(k) {
                    var cr = this._featureRecordCache[k];
                    if (cr) apiByFid[k] = cr;
                }));
            }
            if (this.specialtyGeneData && this.specialtyGeneData.byPatricId) {
                Object.keys(this.specialtyGeneData.byPatricId).forEach(lang.hitch(this, function(fid) {
                    var spArr = this.specialtyGeneData.byPatricId[fid];
                    if (!apiByFid[fid] && spArr && spArr[0]) {
                        apiByFid[fid] = spArr[0];
                    }
                }));
            }
            (this.selection || []).forEach(function(rec) {
                if (!rec) return;
                if (rec.patric_id) apiByFid[String(rec.patric_id).trim()] = rec;
                if (rec.feature_id) apiByFid[String(rec.feature_id).trim()] = rec;
            });

            var nav = GexfJS._node_attr_value || {};
            var famAttrId = nav["family"] || nav["pgfam_id"] || nav["plfam_id"] || nav["figfam_id"];
            var funcAttrId = nav["function"] || nav["product"];
            var featAttrId = nav["features"];
            var blockAttrId = nav["block"] || nav["block_name"] || nav["block_id"];
            var sbFlagAttrId = nav["is_superbubble"];
            var sbIdAttrId = nav["superbubble_id"];
            var altPathAttrId = nav["alternative_path"];
            var invAttrId = nav["inverted_block"];
            var rbAttrId = nav["replicon_bridge"];
            var scafAttrId = nav["is_scaffold_path"];
            var cnvIdAttrId = nav["cnv_cluster_id"];
            var repAmbAttrId = nav["repeat_ambiguity"];

            var specMeta = this.getSpecialtyCategoryMeta ? this.getSpecialtyCategoryMeta() : [];
            var specTagByProp = {};
            specMeta.forEach(function(sm) {
                specTagByProp[sm.property] = sm.tag;
            });
            var specByNode = (this.specialtyGeneData && this.specialtyGeneData.byNodeId) ? this.specialtyGeneData.byNodeId : {};

            var isTruthyAttr = function(attrs, aid) {
                if (typeof aid === "undefined" || !attrs || attrs[aid] == null) return false;
                var v = String(attrs[aid]).replace(/"/g, "").trim().toLowerCase();
                return v === "true" || v === "1" || v === "yes";
            };
            var getCleanAttr = function(attrs, aid) {
                if (typeof aid === "undefined" || !attrs || attrs[aid] == null) return "";
                return cleanCell(String(attrs[aid]).replace(/"/g, ""));
            };

            var seenFam = {};
            var seenFunc = {};
            var seenFid = {};
            var seenGid = {};
            var seenSid = {};
            var seenNid = {};
            var familyList = [];
            var functionList = [];
            var featureIdList = [];
            var genomeIdList = [];
            var sequenceIdList = [];
            var nodeIdList = [];
            var featureRows = [];
            var nodeRows = [];
            var genAttrId = nav["genomes"];
            var seqAttrId = nav["sequences"];

            var isSummaryOnly = Boolean(
                (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0) &&
                !(GexfJS.params && typeof GexfJS.params.currentNode === "number" && GexfJS.params.currentNode >= 0)
            );
            var scopeGenomeFilter = null;
            var scopeSequenceFilter = null;
            if (isSummaryOnly) {
                if (Array.isArray(this._activeTreeCladeGenomes) && this._activeTreeCladeGenomes.length > 0) {
                    scopeGenomeFilter = {};
                    this._activeTreeCladeGenomes.forEach(function(g) {
                        var cg = cleanCell(g);
                        if (cg) scopeGenomeFilter[cg] = true;
                    });
                } else if (GexfJS.params && GexfJS.params.path_active && this._activeHighlightedPathKey) {
                    var sepPos = String(this._activeHighlightedPathKey).indexOf("|");
                    if (sepPos > 0) {
                        var pAttrKey = String(this._activeHighlightedPathKey).slice(0, sepPos);
                        var pValKey = cleanCell(String(this._activeHighlightedPathKey).slice(sepPos + 1));
                        var eavCheck = GexfJS._edge_attr_value || {};
                        var eGenId = eavCheck["genomes"] != null ? String(eavCheck["genomes"]) : null;
                        var eSeqId = eavCheck["sequences"] != null ? String(eavCheck["sequences"]) : null;
                        if (pValKey && (pAttrKey === "genomes" || (eGenId !== null && pAttrKey === eGenId))) {
                            scopeGenomeFilter = {};
                            scopeGenomeFilter[pValKey] = true;
                        } else if (pValKey && (pAttrKey === "sequences" || (eSeqId !== null && pAttrKey === eSeqId))) {
                            scopeSequenceFilter = {};
                            scopeSequenceFilter[pValKey] = true;
                        }
                    }
                }
            }
            var recordGenomeId = function(rawGid) {
                var cg = cleanCell(rawGid);
                if (!cg) return;
                if (scopeGenomeFilter && !scopeGenomeFilter[cg]) return;
                if (!seenGid[cg]) {
                    seenGid[cg] = true;
                    genomeIdList.push(cg);
                }
            };
            var recordSequenceId = function(rawSid, ownerGid) {
                var cs = cleanCell(rawSid);
                if (!cs) return;
                var cg = ownerGid ? cleanCell(ownerGid) : "";
                if (scopeGenomeFilter && cg && !scopeGenomeFilter[cg]) return;
                if (scopeSequenceFilter && !scopeSequenceFilter[cs]) return;
                if (!seenSid[cs]) {
                    seenSid[cs] = true;
                    sequenceIdList.push(cs);
                }
            };

            indices.forEach(lang.hitch(this, function(idx) {
                var node = GexfJS.graph.nodeList[idx];
                if (!node) return;

                var cleanNodeId = cleanCell(node.id);
                if (cleanNodeId && !seenNid[cleanNodeId]) {
                    seenNid[cleanNodeId] = true;
                    nodeIdList.push(cleanNodeId);
                }

                var famId = "";
                if (node.searchMeta && node.searchMeta.family) {
                    famId = cleanCell(node.searchMeta.family);
                } else if (typeof famAttrId !== "undefined" && node.attributes && node.attributes[famAttrId]) {
                    famId = cleanCell(String(node.attributes[famAttrId]).replace(/"/g, ""));
                }

                var funcDesc = "";
                if (node.searchMeta && node.searchMeta.func) {
                    funcDesc = cleanCell(node.searchMeta.func);
                } else if (typeof funcAttrId !== "undefined" && node.attributes && node.attributes[funcAttrId]) {
                    funcDesc = cleanCell(String(node.attributes[funcAttrId]).replace(/"/g, ""));
                } else if (node.label && cleanCell(node.label) !== famId) {
                    funcDesc = cleanCell(node.label);
                }

                var fMap = node.featureMap || null;
                if (!fMap && typeof featAttrId !== "undefined" && node.attributes && node.attributes[featAttrId]) {
                    try {
                        fMap = JSON.parse(String(node.attributes[featAttrId]).replace(/""/g, '"'));
                    } catch (e) {
                        fMap = null;
                    }
                }

                var thisNodeFeatRows = [];
                var thisNodeFids = [];
                var thisNodeGenomes = {};
                var thisNodeSequences = {};
                var thisNodeGenes = [];
                var seenNodeGene = {};

                if (fMap && typeof fMap === "object") {
                    Object.keys(fMap).forEach(lang.hitch(this, function(gid) {
                        if (gid === "info" || gid === "md5" || gid === "start" || gid === "end") return;
                        var contigs = fMap[gid];
                        if (!contigs || typeof contigs !== "object") return;
                        thisNodeGenomes[gid] = true;
                        var contigKeys = Object.keys(contigs);
                        var matchedScopeSeq = !scopeSequenceFilter || contigKeys.some(function(ck) {
                            return Boolean(scopeSequenceFilter[cleanCell(ck)]);
                        });
                        if (matchedScopeSeq) {
                            recordGenomeId(gid);
                        }
                        var baseGName = (this.genomeNameMap && this.genomeNameMap[gid]) ? cleanCell(this.genomeNameMap[gid]) : cleanCell(gid);
                        contigKeys.forEach(function(cid) {
                            thisNodeSequences[cid] = true;
                            recordSequenceId(cid, gid);
                            var feats = contigs[cid];
                            if (!Array.isArray(feats)) return;
                            feats.forEach(function(rawFid) {
                                var fid = cleanCell(String(rawFid).replace(/"/g, ""));
                                if (!fid) return;
                                var apiRec = apiByFid[fid];
                                var featFunc = (apiRec && apiRec.product) ? cleanCell(apiRec.product) : funcDesc;
                                if (!funcDesc && featFunc) {
                                    funcDesc = featFunc;
                                }
                                var featGene = (apiRec && apiRec.gene) ? cleanCell(apiRec.gene) : "";
                                if (featGene && !seenNodeGene[featGene]) {
                                    seenNodeGene[featGene] = true;
                                    thisNodeGenes.push(featGene);
                                }
                                var featGName = (apiRec && apiRec.genome_name) ? cleanCell(apiRec.genome_name) : baseGName;

                                if (!seenFid[fid]) {
                                    seenFid[fid] = true;
                                    featureIdList.push(fid);
                                }
                                thisNodeFids.push(fid);
                                thisNodeFeatRows.push({
                                    feature_id: fid,
                                    family_id: famId,
                                    function_desc: featFunc,
                                    gene: featGene,
                                    genome_id: cleanCell(gid),
                                    genome_name: featGName,
                                    contig_id: cleanCell(cid),
                                    node_id: cleanCell(node.id)
                                });
                            });
                        });
                    }));
                }

                if (Object.keys(thisNodeGenomes).length === 0) {
                    if (node.genomes && typeof node.genomes === "object") {
                        Object.keys(node.genomes).forEach(function(g) {
                            thisNodeGenomes[g] = true;
                            recordGenomeId(g);
                        });
                    } else if (typeof genAttrId !== "undefined" && node.attributes && node.attributes[genAttrId]) {
                        String(node.attributes[genAttrId]).split(",").forEach(function(tok) {
                            var cg = cleanCell(tok.replace(/"/g, ""));
                            if (cg) {
                                thisNodeGenomes[cg] = true;
                                recordGenomeId(cg);
                            }
                        });
                    }
                }
                if (Object.keys(thisNodeSequences).length === 0) {
                    if (node.sequences && typeof node.sequences === "object") {
                        Object.keys(node.sequences).forEach(function(s) {
                            thisNodeSequences[s] = true;
                            recordSequenceId(s, "");
                        });
                    } else if (typeof seqAttrId !== "undefined" && node.attributes && node.attributes[seqAttrId]) {
                        String(node.attributes[seqAttrId]).split(",").forEach(function(tok) {
                            var cs = cleanCell(tok.replace(/"/g, ""));
                            if (cs) {
                                thisNodeSequences[cs] = true;
                                recordSequenceId(cs, "");
                            }
                        });
                    }
                }

                if (funcDesc) {
                    thisNodeFeatRows.forEach(function(r) {
                        if (!r.function_desc) r.function_desc = funcDesc;
                    });
                }

                if (famId && !seenFam[famId]) {
                    seenFam[famId] = true;
                    familyList.push(famId);
                }
                if (funcDesc && !seenFunc[funcDesc]) {
                    seenFunc[funcDesc] = true;
                    functionList.push(funcDesc);
                }

                if (thisNodeFeatRows.length > 0) {
                    Array.prototype.push.apply(featureRows, thisNodeFeatRows);
                } else {
                    featureRows.push({
                        feature_id: "",
                        family_id: famId,
                        function_desc: funcDesc || cleanCell(node.label || node.id),
                        gene: "",
                        genome_id: "",
                        genome_name: "",
                        contig_id: "",
                        node_id: cleanCell(node.id)
                    });
                }

                var attrs = node.attributes || {};
                var blockVal = getCleanAttr(attrs, blockAttrId);
                var nodeTags = [];
                var specEntry = specByNode[node.id];
                if (specEntry && specEntry.categories) {
                    var sTags = [];
                    Object.keys(specEntry.categories).forEach(function(catName) {
                        sTags.push(specTagByProp[catName] || catName);
                    });
                    if (sTags.length > 0) {
                        nodeTags.push("Specialty:" + sTags.join("/"));
                    }
                }
                if (isTruthyAttr(attrs, rbAttrId)) nodeTags.push("replicon_bridge");
                if (isTruthyAttr(attrs, invAttrId)) nodeTags.push("inverted");
                var sbIdVal = getCleanAttr(attrs, sbIdAttrId);
                if (sbIdVal && sbIdVal !== "0" && sbIdVal !== "-1" && sbIdVal.toLowerCase() !== "none") {
                    nodeTags.push("SB#" + sbIdVal);
                } else if (isTruthyAttr(attrs, sbFlagAttrId)) {
                    nodeTags.push("superbubble");
                }
                if (isTruthyAttr(attrs, altPathAttrId)) nodeTags.push("alt_path");
                var cnvVal = getCleanAttr(attrs, cnvIdAttrId);
                if (cnvVal && cnvVal !== "0" && cnvVal !== "-1" && cnvVal.toLowerCase() !== "none") {
                    nodeTags.push("CNV#" + cnvVal);
                } else if (isTruthyAttr(attrs, repAmbAttrId)) {
                    nodeTags.push("local_cnv");
                }
                if (isTruthyAttr(attrs, scafAttrId)) nodeTags.push("scaffold");

                var gList = Object.keys(thisNodeGenomes).sort();
                nodeRows.push({
                    node_idx: idx,
                    node_id: cleanCell(node.id),
                    family_id: famId,
                    gene: thisNodeGenes.join("/"),
                    function_desc: funcDesc || cleanCell(node.label || node.id),
                    genomes: gList,
                    genome_count: gList.length,
                    block: blockVal,
                    annotations: nodeTags,
                    feature_count: thisNodeFids.length,
                    feature_list: thisNodeFids,
                    feature_ids: thisNodeFids.join(";")
                });
            }));

            var inducedEdges = [];
            var restrictToActiveEdges = Boolean(
                isPathDerivedSelection &&
                GexfJS.params &&
                GexfJS.params.path_active &&
                GexfJS.params.activeEdges &&
                Object.keys(GexfJS.params.activeEdges).length > 0
            );
            var edgeList = Array.isArray(GexfJS.graph.edgeList) ? GexfJS.graph.edgeList : [];
            edgeList.forEach(function(e) {
                if (!e) return;
                if (seenIdx[e.source] && seenIdx[e.target]) {
                    if (!restrictToActiveEdges || GexfJS.params.activeEdges[e.id]) {
                        inducedEdges.push(e);
                    }
                }
            });

            // When visiting a single focused phenomenon or specialty locus card, include its 1-hop flanking anchor nodes
            // (tagged "flanking_anchor") and reference bypass edges in Subgraph (chat fmt) so bubble/insertion topology is complete,
            // while keeping Family/Function/Feature lists & tables strictly scoped to the focal nodes.
            var chatNodeRows = nodeRows;
            var chatInducedEdges = inducedEdges;
            var isFocusedVisitLocus = Boolean(
                activeVisitInfo &&
                (activeVisitInfo.kind === "phenomenon_locus" || activeVisitInfo.kind === "specialty_locus") &&
                Array.isArray(activeVisitInfo.anchorIds) &&
                activeVisitInfo.anchorIds.length > 0
            );
            if (isFocusedVisitLocus) {
                chatNodeRows = nodeRows.slice();
                var chatSeenIdx = {};
                Object.keys(seenIdx).forEach(function(k) { chatSeenIdx[k] = true; });

                activeVisitInfo.anchorIds.forEach(lang.hitch(this, function(aid) {
                    var aIdx = this.resolveNodeIndexById(aid);
                    if (aIdx < 0 || chatSeenIdx[aIdx]) return;
                    var aNode = GexfJS.graph.nodeList[aIdx];
                    if (!aNode) return;
                    chatSeenIdx[aIdx] = true;

                    var aFam = (aNode.searchMeta && aNode.searchMeta.family)
                        ? cleanCell(aNode.searchMeta.family)
                        : getCleanAttr(aNode.attributes, famAttrId);
                    var aFunc = (aNode.searchMeta && aNode.searchMeta.func)
                        ? cleanCell(aNode.searchMeta.func)
                        : (getCleanAttr(aNode.attributes, funcAttrId) || ((aNode.label && cleanCell(aNode.label) !== aFam) ? cleanCell(aNode.label) : ""));

                    var aFMap = aNode.featureMap || null;
                    if (!aFMap && typeof featAttrId !== "undefined" && aNode.attributes && aNode.attributes[featAttrId]) {
                        try {
                            aFMap = JSON.parse(String(aNode.attributes[featAttrId]).replace(/""/g, '"'));
                        } catch (e) {
                            aFMap = null;
                        }
                    }
                    var aFids = [];
                    var aGenomes = {};
                    var aGenes = [];
                    var seenAGene = {};
                    if (aFMap && typeof aFMap === "object") {
                        Object.keys(aFMap).forEach(function(gid) {
                            if (gid === "info" || gid === "md5" || gid === "start" || gid === "end") return;
                            var contigs = aFMap[gid];
                            if (!contigs || typeof contigs !== "object") return;
                            aGenomes[gid] = true;
                            Object.keys(contigs).forEach(function(cid) {
                                var feats = contigs[cid];
                                if (!Array.isArray(feats)) return;
                                feats.forEach(function(rawFid) {
                                    var fid = cleanCell(String(rawFid).replace(/"/g, ""));
                                    if (!fid) return;
                                    aFids.push(fid);
                                    var apiRec = apiByFid[fid];
                                    if (!aFunc && apiRec && apiRec.product) aFunc = cleanCell(apiRec.product);
                                    var fg = (apiRec && apiRec.gene) ? cleanCell(apiRec.gene) : "";
                                    if (fg && !seenAGene[fg]) {
                                        seenAGene[fg] = true;
                                        aGenes.push(fg);
                                    }
                                });
                            });
                        });
                    }
                    if (Object.keys(aGenomes).length === 0 && aNode.genomes) {
                        Object.keys(aNode.genomes).forEach(function(g) { aGenomes[g] = true; });
                    }
                    var aBlock = getCleanAttr(aNode.attributes, blockAttrId);
                    var aTags = ["flanking_anchor"];
                    var aSpec = specByNode[aNode.id];
                    if (aSpec && aSpec.categories) {
                        var asTags = [];
                        Object.keys(aSpec.categories).forEach(function(catName) {
                            asTags.push(specTagByProp[catName] || catName);
                        });
                        if (asTags.length > 0) aTags.push("Specialty:" + asTags.join("/"));
                    }
                    var agList = Object.keys(aGenomes).sort();
                    chatNodeRows.push({
                        node_idx: aIdx,
                        node_id: cleanCell(aNode.id),
                        family_id: aFam,
                        gene: aGenes.join("/"),
                        function_desc: aFunc || cleanCell(aNode.label || aNode.id),
                        genomes: agList,
                        genome_count: agList.length,
                        block: aBlock,
                        annotations: aTags,
                        feature_count: aFids.length,
                        feature_list: aFids,
                        feature_ids: aFids.join(";")
                    });
                }));

                var hasExplicitLocusEdges = Boolean(
                    GexfJS.params && (
                        (GexfJS.params.activeEdges && Object.keys(GexfJS.params.activeEdges).length > 0) ||
                        (GexfJS.params.referenceEdges && Object.keys(GexfJS.params.referenceEdges).length > 0)
                    )
                );
                chatInducedEdges = [];
                edgeList.forEach(function(e) {
                    if (!e) return;
                    if (chatSeenIdx[e.source] && chatSeenIdx[e.target]) {
                        if (!hasExplicitLocusEdges ||
                            (GexfJS.params.activeEdges && GexfJS.params.activeEdges[e.id]) ||
                            (GexfJS.params.referenceEdges && GexfJS.params.referenceEdges[e.id]) ||
                            (seenIdx[e.source] && seenIdx[e.target])) {
                            chatInducedEdges.push(e);
                        }
                    }
                });
            }

            if (genomeIdList.length === 0 && scopeGenomeFilter) {
                Object.keys(scopeGenomeFilter).forEach(recordGenomeId);
            }
            if (sequenceIdList.length === 0 && scopeSequenceFilter) {
                Object.keys(scopeSequenceFilter).forEach(function(s) { recordSequenceId(s, ""); });
            }

            return {
                familyList: familyList,
                functionList: functionList,
                featureIdList: featureIdList,
                genomeIdList: genomeIdList,
                sequenceIdList: sequenceIdList,
                nodeIdList: nodeIdList,
                featureRows: featureRows,
                nodeRows: nodeRows,
                inducedEdges: inducedEdges,
                chatNodeRows: chatNodeRows,
                chatInducedEdges: chatInducedEdges
            };
        },

        buildChatSubgraphText: function(data, opts) {
            opts = opts || {};
            var isCompact = Boolean(opts.compact);
            var nodeRows = (data && Array.isArray(data.chatNodeRows) && data.chatNodeRows.length > 0)
                ? data.chatNodeRows
                : ((data && Array.isArray(data.nodeRows)) ? data.nodeRows : []);
            var inducedEdges = (data && Array.isArray(data.chatInducedEdges))
                ? data.chatInducedEdges
                : ((data && Array.isArray(data.inducedEdges)) ? data.inducedEdges : []);
            if (nodeRows.length === 0) {
                return "# Synteny Subgraph Selection (0 nodes)";
            }

            var allGraphGenomes = this.getAllGraphGenomes ? this.getAllGraphGenomes() : [];
            var totalGenomes = allGraphGenomes.length || ((this.graphSummary && this.graphSummary.total_genomes) ? Number(this.graphSummary.total_genomes) : 0);
            var kParam = (this.graphSummary && this.graphSummary.parameters && this.graphSummary.parameters.k)
                ? (", k=" + this.graphSummary.parameters.k)
                : "";

            var sanitizePipe = function(s) {
                return String(s == null ? "" : s).replace(/\|/g, "/").replace(/[\r\n\t]+/g, " ").trim();
            };

            // Collect all genomes participating in the selected nodes or induced edges
            var selGenomeSet = {};
            nodeRows.forEach(function(nr) {
                (nr.genomes || []).forEach(function(g) { selGenomeSet[g] = true; });
            });

            var eav = GexfJS._edge_attr_value || {};
            var eGenAttr = eav["genomes"];
            var eInvAttr = eav["inverted_block"];
            var eRjAttr = eav["rearrangement_junction"];
            var eRbAttr = eav["replicon_bridge"];
            var eAltAttr = eav["alternative_path"];
            var eScafAttr = eav["is_scaffold_path"];

            var isTruthyEdgeAttr = function(attrs, aid) {
                if (typeof aid === "undefined" || !attrs || attrs[aid] == null) return false;
                var v = String(attrs[aid]).replace(/"/g, "").trim().toLowerCase();
                return v === "true" || v === "1" || v === "yes";
            };
            var getEdgeGenomes = function(e) {
                if (e.genomes && Object.keys(e.genomes).length > 0) {
                    return Object.keys(e.genomes).sort();
                }
                if (typeof eGenAttr !== "undefined" && e.attributes && e.attributes[eGenAttr]) {
                    return String(e.attributes[eGenAttr]).split(",").map(function(s) {
                        return s.replace(/"/g, "").trim();
                    }).filter(Boolean).sort();
                }
                return [];
            };

            var dirEdges = [];
            var bidirEdges = [];
            var totalDeg = {};
            var inEdges = {};
            var outEdges = {};
            var bidirAdj = {};

            nodeRows.forEach(function(nr) {
                totalDeg[nr.node_id] = 0;
                inEdges[nr.node_id] = [];
                outEdges[nr.node_id] = [];
                bidirAdj[nr.node_id] = [];
            });

            var nodeList = (GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) ? GexfJS.graph.nodeList : [];
            inducedEdges.forEach(function(e, localIdx) {
                var sNode = nodeList[e.source];
                var tNode = nodeList[e.target];
                if (!sNode || !tNode) return;
                var uId = String(sNode.id).trim();
                var vId = String(tNode.id).trim();
                if (typeof totalDeg[uId] === "undefined" || typeof totalDeg[vId] === "undefined") return;

                var eGens = getEdgeGenomes(e);
                eGens.forEach(function(g) { selGenomeSet[g] = true; });

                var eTags = [];
                var eAttrs = e.attributes || {};
                if (isTruthyEdgeAttr(eAttrs, eRbAttr)) eTags.push("replicon_bridge");
                if (isTruthyEdgeAttr(eAttrs, eRjAttr)) eTags.push("rearrangement_junction");
                if (isTruthyEdgeAttr(eAttrs, eInvAttr)) eTags.push("inverted");
                if (isTruthyEdgeAttr(eAttrs, eAltAttr)) eTags.push("alt_path");
                if (isTruthyEdgeAttr(eAttrs, eScafAttr)) eTags.push("scaffold");

                var hasFwd = Boolean(e.hasForwardDir);
                var hasRev = Boolean(e.hasReverseDir);
                var isUnidir = (hasFwd !== hasRev);
                var fromId = (!hasFwd && hasRev) ? vId : uId;
                var toId = (!hasFwd && hasRev) ? uId : vId;
                var sig = (isUnidir ? "D" : "B") + "|" + eGens.join(",") + "|" + eTags.join(",");

                totalDeg[fromId] = (totalDeg[fromId] || 0) + 1;
                totalDeg[toId] = (totalDeg[toId] || 0) + 1;

                var rec = {
                    idx: localIdx,
                    from: fromId,
                    to: toId,
                    isBidir: !isUnidir,
                    genomes: eGens,
                    tags: eTags,
                    sig: sig,
                    visited: false
                };

                if (isUnidir) {
                    dirEdges.push(rec);
                    outEdges[fromId].push(rec);
                    inEdges[toId].push(rec);
                } else {
                    bidirEdges.push(rec);
                    bidirAdj[fromId].push(rec);
                    if (toId !== fromId) {
                        bidirAdj[toId].push(rec);
                    }
                }
            });

            // Lossless linear chain coalescing: only collapse internal degree-2 vertices whose incident edges share identical genomes & tags
            var isCollapsibleDirNode = function(nid) {
                return totalDeg[nid] === 2 &&
                    inEdges[nid].length === 1 &&
                    outEdges[nid].length === 1 &&
                    inEdges[nid][0].sig === outEdges[nid][0].sig;
            };

            var chains = [];
            var walkDirChain = function(startEdge) {
                var nodes = [startEdge.from, startEdge.to];
                startEdge.visited = true;
                var cur = startEdge.to;
                while (isCollapsibleDirNode(cur)) {
                    var nxt = outEdges[cur][0];
                    if (!nxt || nxt.visited) break;
                    nxt.visited = true;
                    nodes.push(nxt.to);
                    cur = nxt.to;
                }
                chains.push({
                    nodes: nodes,
                    sep: " -> ",
                    genomes: startEdge.genomes,
                    tags: startEdge.tags
                });
            };

            dirEdges.forEach(function(de) {
                if (!de.visited && !isCollapsibleDirNode(de.from)) {
                    walkDirChain(de);
                }
            });
            // Handle any pure unbranched directed cycles
            dirEdges.forEach(function(de) {
                if (!de.visited) {
                    walkDirChain(de);
                }
            });

            var isCollapsibleBidirNode = function(nid) {
                return totalDeg[nid] === 2 &&
                    bidirAdj[nid].length === 2 &&
                    bidirAdj[nid][0].sig === bidirAdj[nid][1].sig;
            };
            var walkBidirChain = function(startEdge, startNode) {
                var cur = (startEdge.from === startNode) ? startEdge.to : startEdge.from;
                var nodes = [startNode, cur];
                startEdge.visited = true;
                while (isCollapsibleBidirNode(cur)) {
                    var cand0 = bidirAdj[cur][0];
                    var cand1 = bidirAdj[cur][1];
                    var nxt = (!cand0.visited) ? cand0 : ((!cand1.visited) ? cand1 : null);
                    if (!nxt) break;
                    nxt.visited = true;
                    var nxtNode = (nxt.from === cur) ? nxt.to : nxt.from;
                    nodes.push(nxtNode);
                    cur = nxtNode;
                }
                chains.push({
                    nodes: nodes,
                    sep: " <-> ",
                    genomes: startEdge.genomes,
                    tags: startEdge.tags
                });
            };

            bidirEdges.forEach(function(be) {
                if (be.visited) return;
                if (!isCollapsibleBidirNode(be.from)) {
                    walkBidirChain(be, be.from);
                } else if (!isCollapsibleBidirNode(be.to)) {
                    walkBidirChain(be, be.to);
                }
            });
            bidirEdges.forEach(function(be) {
                if (!be.visited) {
                    walkBidirChain(be, be.from);
                }
            });

            // Sort chains by higher genome support first, then longer chains, then numeric starting node ID
            var parseNumId = function(nid) {
                var n = parseFloat(nid);
                return isNaN(n) ? Infinity : n;
            };
            chains.sort(function(a, b) {
                if (b.genomes.length !== a.genomes.length) return b.genomes.length - a.genomes.length;
                if (b.nodes.length !== a.nodes.length) return b.nodes.length - a.nodes.length;
                var na = parseNumId(a.nodes[0]), nb = parseNumId(b.nodes[0]);
                if (na !== nb) return na - nb;
                return String(a.nodes[0]).localeCompare(String(b.nodes[0]));
            });

            // Order nodeRows following chain walk appearance so ## Nodes aligns naturally with ## Topology
            var nodeOrderRank = {};
            var rankCounter = 1;
            chains.forEach(function(ch) {
                ch.nodes.forEach(function(nid) {
                    if (!nodeOrderRank[nid]) {
                        nodeOrderRank[nid] = rankCounter++;
                    }
                });
            });
            var orderedNodes = nodeRows.slice().sort(function(a, b) {
                var ra = nodeOrderRank[a.node_id] || Infinity;
                var rb = nodeOrderRank[b.node_id] || Infinity;
                if (ra !== rb) return ra - rb;
                var na = parseNumId(a.node_id), nb = parseNumId(b.node_id);
                if (na !== nb) return na - nb;
                return String(a.node_id).localeCompare(String(b.node_id));
            });

            var formatEdgeGenomes = function(eGens) {
                var k = eGens.length;
                if (totalGenomes > 0 && k === totalGenomes) {
                    return "all " + k + "/" + totalGenomes + " genomes";
                }
                var denomStr = totalGenomes > 0 ? (k + "/" + totalGenomes + " genomes") : (k + " genome" + (k === 1 ? "" : "s"));
                if (k === 0) return denomStr;
                if (k <= 6) {
                    return denomStr + ": " + eGens.join(", ");
                }
                if (totalGenomes > 0 && (totalGenomes - k) > 0 && (totalGenomes - k) <= 3 && allGraphGenomes.length === totalGenomes) {
                    var eSet = {};
                    eGens.forEach(function(g) { eSet[g] = true; });
                    var missing = allGraphGenomes.filter(function(g) { return !eSet[g]; });
                    if (missing.length > 0 && missing.length <= 3) {
                        return denomStr + ": all except " + missing.join(", ");
                    }
                }
                return denomStr + ": " + eGens.slice(0, 5).join(", ") + " (+" + (k - 5) + " more)";
            };

            // In compact mode (301-1,000 node Copilot tier), summarize >=2 consecutive unbranched,
            // unannotated interior hypothetical-protein nodes inline in ## Topology and omit their redundant table rows
            var nodeById = {};
            orderedNodes.forEach(function(nr) { nodeById[nr.node_id] = nr; });
            var isUnannotatedHypothetical = function(nr) {
                if (!nr) return false;
                if (nr.gene && String(nr.gene).trim()) return false;
                if (nr.annotations && nr.annotations.length > 0) return false;
                var fn = String(nr.function_desc || "").trim();
                if (!fn || fn === "-") return true;
                return /^(?:fig\d+\s*:\s*)?(?:hypothetical protein|uncharacterized protein|putative uncharacterized protein|duf\d+(?:\s+domain-containing|\s+family)?\s+protein)s?$/i.test(fn);
            };

            var collapsedHypoNodeIds = {};
            var collapsedHypoCount = 0;
            var formattedChainStrings = chains.map(function(ch) {
                if (!isCompact || ch.nodes.length < 4) {
                    return ch.nodes.map(function(nid) { return "n" + nid; }).join(ch.sep);
                }
                var tokens = ["n" + ch.nodes[0]];
                var i = 1;
                var lastInterior = ch.nodes.length - 2;
                while (i <= lastInterior) {
                    if (isUnannotatedHypothetical(nodeById[ch.nodes[i]])) {
                        var runEnd = i;
                        while (runEnd + 1 <= lastInterior && isUnannotatedHypothetical(nodeById[ch.nodes[runEnd + 1]])) {
                            runEnd++;
                        }
                        var runLen = runEnd - i + 1;
                        if (runLen >= 2) {
                            for (var k = i; k <= runEnd; k++) {
                                if (!collapsedHypoNodeIds[ch.nodes[k]]) {
                                    collapsedHypoNodeIds[ch.nodes[k]] = true;
                                    collapsedHypoCount++;
                                }
                            }
                            tokens.push("[" + runLen + "x hypothetical: n" + ch.nodes[i] + "..n" + ch.nodes[runEnd] + "]");
                            i = runEnd + 1;
                            continue;
                        }
                    }
                    tokens.push("n" + ch.nodes[i]);
                    i++;
                }
                tokens.push("n" + ch.nodes[ch.nodes.length - 1]);
                return tokens.join(ch.sep);
            });

            var lines = [];
            lines.push(
                "# Synteny Subgraph Selection (" + orderedNodes.length + " node" + (orderedNodes.length === 1 ? "" : "s") +
                ", " + inducedEdges.length + " induced edge" + (inducedEdges.length === 1 ? "" : "s") +
                (totalGenomes > 0 ? (" | Graph: " + totalGenomes + " genomes" + kParam) : "") + ")" +
                (isCompact ? " [Auto-compact]" : "")
            );
            var hlName = (window.GexfJS && GexfJS.params && GexfJS.params.currentHighlightName) ? String(GexfJS.params.currentHighlightName).trim() : "";
            if (hlName && hlName !== "Selection") {
                lines.push("Context: " + hlName);
            }

            var selGenomes = Object.keys(selGenomeSet).sort();
            if (selGenomes.length > 0) {
                var maxLegend = 20;
                var shownGen = selGenomes.slice(0, maxLegend).map(lang.hitch(this, function(gid) {
                    var gName = (this.genomeNameMap && this.genomeNameMap[gid]) ? sanitizePipe(this.genomeNameMap[gid]) : "";
                    return (gName && gName !== gid) ? (gid + "=" + gName) : gid;
                }));
                var extraGen = selGenomes.length > maxLegend ? (" (+" + (selGenomes.length - maxLegend) + " more)") : "";
                lines.push("Genomes in selection (" + selGenomes.length + (totalGenomes > 0 ? ("/" + totalGenomes) : "") + "): " + shownGen.join("; ") + extraGen);
            }

            lines.push("");
            if (isCompact) {
                lines.push("## Nodes (compact: node | family | gene | function | genomes | block | annotations)");
            } else {
                lines.push("## Nodes (node | family | gene | function | genomes | block | annotations | sample_features)");
            }
            orderedNodes.forEach(function(nr) {
                if (isCompact && collapsedHypoNodeIds[nr.node_id]) return;
                var gRatio = totalGenomes > 0 ? (nr.genome_count + "/" + totalGenomes) : String(nr.genome_count);
                var rowCells = [
                    "n" + sanitizePipe(nr.node_id),
                    sanitizePipe(nr.family_id) || "-",
                    sanitizePipe(nr.gene) || "-",
                    sanitizePipe(nr.function_desc) || "-",
                    gRatio,
                    sanitizePipe(nr.block) || "-",
                    (nr.annotations && nr.annotations.length > 0) ? sanitizePipe(nr.annotations.join(", ")) : "-"
                ];
                if (!isCompact) {
                    var fList = nr.feature_list || [];
                    var featSample = "-";
                    if (fList.length > 0) {
                        if (fList.length <= 2) {
                            featSample = fList.join(", ");
                        } else {
                            featSample = fList[0] + " (+" + (fList.length - 1) + ")";
                        }
                    }
                    rowCells.push(String(featSample).replace(/[\r\n\t]+/g, " ").trim());
                }
                lines.push(rowCells.join(" | "));
            });
            if (isCompact && collapsedHypoCount > 0) {
                lines.push("# Collapsed " + collapsedHypoCount + " unbranched interior unannotated hypothetical-protein node(s); shown inline as [Nx hypothetical: nA..nB] in ## Topology.");
            }

            lines.push("");
            lines.push("## Topology (collapsed linear chains & branch edges within selection; -> unidirectional, <-> bidirectional/inverted)");
            if (chains.length === 0) {
                lines.push("No induced edges connect the selected node(s) within this selection.");
            } else {
                chains.forEach(function(ch, cIdx) {
                    var chainStr = formattedChainStrings[cIdx];
                    var metaParts = [formatEdgeGenomes(ch.genomes)];
                    if (ch.tags && ch.tags.length > 0) {
                        metaParts.push(ch.tags.join(", "));
                    }
                    lines.push(chainStr + " [" + metaParts.join(" | ") + "]");
                });
                var isolated = orderedNodes.filter(function(nr) { return !totalDeg[nr.node_id]; }).map(function(nr) { return "n" + nr.node_id; });
                if (isolated.length > 0) {
                    lines.push("Isolated selected nodes (no edges within selection): " + isolated.join(", "));
                }
            }

            return lines.join("\n");
        },

        copyTextToClipboard: function(text) {
            var str = String(text == null ? "" : text);
            var fallbackCopy = function() {
                var ta = document.createElement("textarea");
                ta.value = str;
                ta.setAttribute("readonly", "");
                ta.style.position = "fixed";
                ta.style.top = "-9999px";
                ta.style.left = "-9999px";
                document.body.appendChild(ta);
                ta.select();
                try { document.execCommand("copy"); } catch (e) {}
                document.body.removeChild(ta);
            };
            if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                navigator.clipboard.writeText(str).then(null, fallbackCopy);
            } else {
                fallbackCopy();
            }
        },

        flashCopyButtonFeedback: function() {
            var btnNode = this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.CopySelection && this.selectionActionBar._actions.CopySelection.button;
            if (!btnNode) return;
            if (this._copyFeedbackTimer) {
                clearTimeout(this._copyFeedbackTimer);
            }
            query(".ActionButtonText", btnNode).forEach(function(n) { n.innerHTML = "COPIED!"; });
            domStyle.set(btnNode, {
                background: "rgba(46, 125, 50, 0.35)",
                borderRadius: "4px",
                boxShadow: "inset 0 0 0 1px #a5d6a7"
            });
            this._copyFeedbackTimer = setTimeout(lang.hitch(this, function() {
                this._copyFeedbackTimer = null;
                if (!btnNode) return;
                query(".ActionButtonText", btnNode).forEach(function(n) { n.innerHTML = "COPY"; });
                domStyle.set(btnNode, {
                    background: "",
                    borderRadius: "",
                    boxShadow: ""
                });
            }), 1200);
        },

        executeGraphCopy: function(mode) {
            var data = this.getCopySelectionData();
            if (mode === "subgraph_chat") {
                this.copyTextToClipboard(this.buildChatSubgraphText(data));
                this.flashCopyButtonFeedback();
                return;
            }

            var csvBox = this.copyMenuDiv ? this.copyMenuDiv.querySelector("#gexfCopyAsCsv") : null;
            var asCsv = Boolean(csvBox && csvBox.checked);
            var csvEscape = function(val) {
                var s = String(val == null ? "" : val);
                if (/[",\r\n]/.test(s)) {
                    return '"' + s.replace(/"/g, '""') + '"';
                }
                return s;
            };
            var formatRow = function(cells) {
                return asCsv ? cells.map(csvEscape).join(",") : cells.join("\t");
            };

            var listItems = null;
            if (mode === "family_ids") {
                listItems = data.familyList;
            } else if (mode === "function_descs") {
                listItems = data.functionList;
            } else if (mode === "feature_ids") {
                listItems = data.featureIdList;
            } else if (mode === "genome_ids") {
                listItems = data.genomeIdList;
            } else if (mode === "sequence_ids") {
                listItems = data.sequenceIdList;
            } else if (mode === "node_ids") {
                listItems = data.nodeIdList;
            }
            if (listItems !== null) {
                this.copyTextToClipboard(asCsv ? listItems.map(csvEscape).join(",") : listItems.join("\n"));
                this.flashCopyButtonFeedback();
                return;
            }

            var outLines = [];
            if (mode === "table_core_w_header" || mode === "table_core_wo_header") {
                if (mode === "table_core_w_header") {
                    outLines.push(formatRow(["Feature ID", "Family ID", "Function Description"]));
                }
                data.featureRows.forEach(function(r) {
                    outLines.push(formatRow([r.feature_id, r.family_id, r.function_desc]));
                });
            } else if (mode === "table_full_w_header") {
                outLines.push(formatRow(["Feature ID", "Family ID", "Function Description", "Gene", "Genome ID", "Genome Name", "Contig ID", "Node ID"]));
                data.featureRows.forEach(function(r) {
                    outLines.push(formatRow([r.feature_id, r.family_id, r.function_desc, r.gene, r.genome_id, r.genome_name, r.contig_id, r.node_id]));
                });
            } else if (mode === "table_nodes_w_header") {
                outLines.push(formatRow(["Node ID", "Family ID", "Function Description", "Genomes", "Features", "Feature IDs"]));
                data.nodeRows.forEach(function(r) {
                    outLines.push(formatRow([r.node_id, r.family_id, r.function_desc, r.genome_count, r.feature_count, r.feature_ids]));
                });
            }

            this.copyTextToClipboard(outLines.join("\n"));
            this.flashCopyButtonFeedback();
        },

        findCopilotChatButton: function() {
            if (window.App && window.App.chatButton && window.App.chatButton.domNode) {
                return window.App.chatButton;
            }
            var widgets = registry && typeof registry.toArray === "function" ? registry.toArray() : [];
            for (var i = 0; i < widgets.length; i++) {
                if (widgets[i] && widgets[i].baseClass === "ChatButton") {
                    return widgets[i];
                }
            }
            var domBtn = document.querySelector(".ChatButton");
            return (domBtn && registry && registry.byNode) ? registry.byNode(domBtn) : null;
        },

        COPILOT_COMPACT_THRESHOLD: 300,
        COPILOT_MAX_NODES: 1000,

        getUtf8ByteLength: function(str) {
            var s = String(str == null ? "" : str);
            if (typeof window.Blob === "function") {
                try { return new Blob([s]).size; } catch (e) {}
            }
            return s.length;
        },

        formatCopilotByteSize: function(bytes) {
            var b = Number(bytes) || 0;
            if (b < 1024) return b + " B";
            if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
            return (b / (1024 * 1024)).toFixed(1) + " MB";
        },

        buildCopilotAttachmentFilename: function(cNodes, cEdges, ctxLabel, isCompact, seqNum) {
            var rawSlug = String(ctxLabel || "selection").toLowerCase()
                .replace(/^current\s+selection$/i, "selection")
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "");
            if (!rawSlug) rawSlug = "selection";
            if (rawSlug.length > 26) {
                rawSlug = rawSlug.slice(0, 26).replace(/_+$/g, "");
            }
            var seqSuffix = (typeof seqNum === "number" && seqNum > 0) ? ("_q" + seqNum) : "";
            return "synteny_subgraph_" + rawSlug + "_" + cNodes + "n_" + cEdges + "e" + (isCompact ? "_compact" : "") + seqSuffix + ".txt";
        },

        closeAskCopilotPopup: function() {
            if (this._copilotOutsideClickHandle) {
                this._copilotOutsideClickHandle.remove();
                this._copilotOutsideClickHandle = null;
            }
            if (this.copilotMenu) {
                try { popup.close(this.copilotMenu); } catch (e) {}
            }
            this._copilotPopupOpen = false;
        },

        openAskCopilotPopup: function(button) {
            if (!this.copilotMenu || !this.copilotMenuDiv) return;

            var isLoggedIn = Boolean(window.App && window.App.authorizationToken && window.App.user && window.App.user.l_id);
            var chatBtn = this.findCopilotChatButton();
            if (!isLoggedIn) {
                if (chatBtn && typeof chatBtn._showLoginPrompt === "function") {
                    chatBtn._showLoginPrompt();
                } else {
                    Topic.publish("/login");
                }
                return;
            }

            if (this._copilotPopupOpen) {
                this.closeAskCopilotPopup();
                return;
            }

            var copyData = this.getCopySelectionData();
            var cNodes = copyData.chatNodeRows ? copyData.chatNodeRows.length : copyData.nodeRows.length;
            var cEdges = copyData.chatInducedEdges ? copyData.chatInducedEdges.length : (copyData.inducedEdges ? copyData.inducedEdges.length : 0);
            var visitInfo = this.getActiveVisitCardInfo ? this.getActiveVisitCardInfo() : null;
            var ctxLabel = (visitInfo && visitInfo.label) ||
                (window.GexfJS && GexfJS.params && GexfJS.params.currentHighlightName) ||
                "Current Selection";

            var maxNodes = this.COPILOT_MAX_NODES || 1000;
            var compactThreshold = this.COPILOT_COMPACT_THRESHOLD || 300;
            var isOverCap = (cNodes === 0 || cNodes > maxNodes);
            var isCompact = (!isOverCap && cNodes > compactThreshold);
            this._copilotOverCap = isOverCap;

            var subgraphCtx = "";
            var attachFileName = "";
            var sizeLabel = "";
            var nextSeq = (this._copilotAttachSeq || 0) + 1;
            if (!isOverCap) {
                subgraphCtx = this.buildChatSubgraphText(copyData, { compact: isCompact });
                attachFileName = this.buildCopilotAttachmentFilename(cNodes, cEdges, ctxLabel, isCompact, nextSeq);
                sizeLabel = this.formatCopilotByteSize(this.getUtf8ByteLength(subgraphCtx));
            }
            this._pendingCopilotSubgraphCtx = subgraphCtx;
            this._pendingCopilotFileName = attachFileName;

            var escHtml = function(s) {
                return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            };

            var badgeEl = this.copilotMenuDiv.querySelector("#gexfCopilotCtxBadge");
            var sendBtn = this.copilotMenuDiv.querySelector("#gexfCopilotSendBtn");
            var qInput = this.copilotMenuDiv.querySelector("#gexfCopilotQuestionInput");
            var chipsRow = this.copilotMenuDiv.querySelector("#gexfCopilotChipsRow");
            var previewDetails = this.copilotMenuDiv.querySelector("#gexfCopilotPreviewDetails");
            var previewSummary = this.copilotMenuDiv.querySelector("#gexfCopilotPreviewSummary");
            var previewPre = this.copilotMenuDiv.querySelector("#gexfCopilotPreviewPre");

            if (badgeEl) {
                if (cNodes === 0) {
                    badgeEl.style.background = "#fef2f2";
                    badgeEl.style.color = "#991b1b";
                    badgeEl.style.borderColor = "#fecaca";
                    badgeEl.innerHTML = '<i class="fa icon-exclamation-circle" style="margin-right:4px; color:inherit;"></i><b>No graph nodes selected.</b> Select nodes or visit an annotation card first.';
                } else if (cNodes > maxNodes) {
                    badgeEl.style.background = "#fef2f2";
                    badgeEl.style.color = "#991b1b";
                    badgeEl.style.borderColor = "#fecaca";
                    badgeEl.innerHTML =
                        '<i class="fa icon-exclamation-triangle" style="margin-right:4px; color:inherit;"></i><b>Selection too large for Copilot:</b> <b>' +
                        cNodes.toLocaleString() + '</b> nodes (max <b>' + maxNodes.toLocaleString() + '</b>)' +
                        '<div style="margin-top:3px; font-size:10.5px; color:#7f1d1d;">Step into a specific locus card or use <b>Select</b> (box / brush / strand) to focus on &le;' +
                        maxNodes.toLocaleString() + ' nodes.</div>';
                } else if (isCompact) {
                    badgeEl.style.background = "#fffbeb";
                    badgeEl.style.color = "#92400e";
                    badgeEl.style.borderColor = "#fde68a";
                    badgeEl.innerHTML =
                        '<i class="fa icon-sitemap" style="margin-right:4px; color:inherit;"></i><b>Graph context (auto-compact):</b> ' +
                        '<span style="font-weight:600;">' + escHtml(ctxLabel) + '</span> &middot; <b>' +
                        cNodes + '</b> nodes, <b>' + cEdges + '</b> edges (' + sizeLabel + ')' +
                        '<div style="margin-top:2px; font-size:10.5px; color:#78350f;">&gt;' + compactThreshold +
                        ' nodes: feature IDs &amp; unbranched hypothetical runs auto-compacted for LLM accuracy.</div>';
                } else {
                    badgeEl.style.background = "#e0f2fe";
                    badgeEl.style.color = "#0c4a6e";
                    badgeEl.style.borderColor = "#bae6fd";
                    badgeEl.innerHTML =
                        '<i class="fa icon-sitemap" style="margin-right:4px; color:inherit;"></i><b>Graph context:</b> ' +
                        '<span style="font-weight:600;">' + escHtml(ctxLabel) + '</span> &middot; <b>' +
                        cNodes + '</b> node' + (cNodes === 1 ? "" : "s") +
                        ', <b>' + cEdges + '</b> edge' + (cEdges === 1 ? "" : "s") + ' (' + sizeLabel + ')';
                }
            }

            if (sendBtn) {
                sendBtn.disabled = isOverCap;
                sendBtn.style.opacity = isOverCap ? "0.48" : "1";
                sendBtn.style.cursor = isOverCap ? "not-allowed" : "pointer";
            }
            if (qInput) {
                qInput.disabled = isOverCap;
                qInput.style.background = isOverCap ? "#f8fafc" : "#fff";
            }
            if (chipsRow) {
                chipsRow.style.opacity = isOverCap ? "0.45" : "1";
                chipsRow.style.pointerEvents = isOverCap ? "none" : "auto";
            }
            if (previewDetails) {
                previewDetails.open = false;
                previewDetails.style.display = isOverCap ? "none" : "block";
            }
            if (previewSummary && !isOverCap) {
                previewSummary.textContent = "Preview hidden graph context (" + (isCompact ? "Auto-compact" : "Full detail") + " \u00b7 " + sizeLabel + ")";
            }
            if (previewPre) {
                previewPre.textContent = subgraphCtx;
            }

            var targetBtn = button || (this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.AskCopilot && this.selectionActionBar._actions.AskCopilot.button);
            popup.open({
                popup: this.copilotMenu,
                around: targetBtn,
                orient: ["before-centered", "above", "below"],
                onCancel: lang.hitch(this, function() {
                    this.closeAskCopilotPopup();
                })
            });
            this._copilotPopupOpen = true;

            if (this._copilotOutsideClickHandle) {
                this._copilotOutsideClickHandle.remove();
            }
            this._copilotOutsideClickHandle = on(document, "mousedown", lang.hitch(this, function(evt) {
                var t = evt && evt.target;
                if (!t) return;
                if (this.copilotMenu && this.copilotMenu.domNode && this.copilotMenu.domNode.contains(t)) return;
                if (targetBtn && targetBtn.contains && targetBtn.contains(t)) return;
                this.closeAskCopilotPopup();
            }));

            if (qInput && !isOverCap) {
                setTimeout(function() {
                    qInput.focus();
                    if (qInput.value) {
                        qInput.select();
                    }
                }, 30);
            }
        },

        submitAskCopilotFromPopup: function() {
            if (!this.copilotMenuDiv || this._copilotOverCap) return;
            var qInput = this.copilotMenuDiv.querySelector("#gexfCopilotQuestionInput");
            var newSessBox = this.copilotMenuDiv.querySelector("#gexfCopilotNewSession");
            var question = qInput ? String(qInput.value || "").trim() : "";
            if (!question) {
                if (qInput) {
                    qInput.style.borderColor = "#dc2626";
                    qInput.focus();
                    setTimeout(function() { qInput.style.borderColor = "#94a3b8"; }, 1200);
                }
                return;
            }

            var startNewSession = Boolean(newSessBox && newSessBox.checked);
            var existingChatBtn = this.findCopilotChatButton();
            if (!startNewSession && existingChatBtn && existingChatBtn.controllerPanel &&
                existingChatBtn.controllerPanel.inputWidget && existingChatBtn.controllerPanel.inputWidget.isSubmitting) {
                Topic.publish("/Notification", {
                    message: "Copilot is still finishing the previous response. Wait for it to complete (or click Stop in Copilot), or check 'Start in new chat'."
                });
                return;
            }
            // Recompute fresh context at submit time in case background feature enrichment finished while typing
            var freshData = this.getCopySelectionData();
            var freshNodes = freshData.chatNodeRows ? freshData.chatNodeRows.length : freshData.nodeRows.length;
            var freshEdges = freshData.chatInducedEdges ? freshData.chatInducedEdges.length : (freshData.inducedEdges ? freshData.inducedEdges.length : 0);
            var maxNodes = this.COPILOT_MAX_NODES || 1000;
            if (freshNodes === 0 || freshNodes > maxNodes) {
                Topic.publish("/Notification", {
                    message: freshNodes === 0
                        ? "No graph nodes selected for Copilot."
                        : ("Selection has " + freshNodes + " nodes (max " + maxNodes + " for Copilot). Please select a smaller region.")
                });
                return;
            }
            var useCompact = freshNodes > (this.COPILOT_COMPACT_THRESHOLD || 300);
            var visitInfo = this.getActiveVisitCardInfo ? this.getActiveVisitCardInfo() : null;
            var ctxLabel = (visitInfo && visitInfo.label) ||
                (window.GexfJS && GexfJS.params && GexfJS.params.currentHighlightName) ||
                "Current Selection";
            this._copilotAttachSeq = (this._copilotAttachSeq || 0) + 1;
            var subgraphCtx = this.buildChatSubgraphText(freshData, { compact: useCompact }) || this._pendingCopilotSubgraphCtx || "";
            var attachFileName = this.buildCopilotAttachmentFilename(freshNodes, freshEdges, ctxLabel, useCompact, this._copilotAttachSeq) || this._pendingCopilotFileName || "synteny_subgraph.txt";

            if (qInput) qInput.value = "";
            this.closeAskCopilotPopup();
            this.sendQuestionToCopilot(question, subgraphCtx, startNewSession, {
                seq: this._copilotAttachSeq,
                label: ctxLabel,
                nodes: freshNodes,
                edges: freshEdges,
                isCompact: useCompact,
                fileName: attachFileName
            });
        },

        clampCopilotSubgraphForPageContext: function(ctxText, maxBytes) {
            var str = String(ctxText || "");
            var limit = maxBytes || (120 * 1024);
            if (!str || this.getUtf8ByteLength(str) <= limit) {
                return str;
            }
            var lines = str.split("\n");
            var kept = [];
            var used = 0;
            for (var i = 0; i < lines.length; i++) {
                var lineBytes = this.getUtf8ByteLength(lines[i]) + 1;
                if (used + lineBytes > limit) break;
                kept.push(lines[i]);
                used += lineBytes;
            }
            kept.push("");
            kept.push("[Truncated at " + Math.round(limit / 1024) + " KB to fit LLM context budget; select a smaller subgraph region for complete detail.]");
            return kept.join("\n");
        },

        sanitizeCopilotPanelForGexf: function(panel) {
            if (!panel) return;
            var safeGexfStatePrompt = "Currently viewing an interactive Panaconda Synteny Graph in the BV-BRC Synteny Graph viewer. " +
                "Do not attempt to fetch or parse a raw .gexf workspace file; answer questions using the active synteny selection in page context or conversation history.";
            var locUrl = (window.location.pathname || "") + (window.location.search || "") + (window.location.hash || "");
            var onGexfPage = /\.gexf(?:[?#&]|$)/i.test(locUrl);

            if (onGexfPage) {
                var desiredPrompt = panel._activeGexfSubgraphStatePrompt ||
                    ((typeof panel.statePrompt === "string" && /\.gexf/i.test(panel.statePrompt)) ? safeGexfStatePrompt : null);
                if (desiredPrompt) {
                    panel.statePrompt = desiredPrompt;
                    if (panel.inputWidget) {
                        if (typeof panel.inputWidget.setStatePrompt === "function") {
                            panel.inputWidget.setStatePrompt(desiredPrompt);
                        } else {
                            panel.inputWidget.statePrompt = desiredPrompt;
                        }
                    }
                } else if (panel.inputWidget && typeof panel.inputWidget.statePrompt === "string" && /\.gexf/i.test(panel.inputWidget.statePrompt)) {
                    if (typeof panel.inputWidget.setStatePrompt === "function") {
                        panel.inputWidget.setStatePrompt(safeGexfStatePrompt);
                    } else {
                        panel.inputWidget.statePrompt = safeGexfStatePrompt;
                    }
                }
            }

            // Guard against async /get-path-state or 3s path polling overwriting statePrompt with /workspace/.../*.gexf
            // While on a .gexf URL, preserve _activeGexfSubgraphStatePrompt (or safeGexfStatePrompt); clear automatically once user leaves .gexf.
            if (!panel._gexfStatePromptGuardInstalled && typeof panel._handleSetStatePrompt === "function") {
                var origHandleSetStatePrompt = panel._handleSetStatePrompt;
                panel._handleSetStatePrompt = function() {
                    var curUrl = (window.location.pathname || "") + (window.location.search || "") + (window.location.hash || "");
                    if (/\.gexf(?:[?#&]|$)/i.test(curUrl)) {
                        if (this._activeGexfSubgraphStatePrompt) {
                            this.statePrompt = this._activeGexfSubgraphStatePrompt;
                        } else if (typeof this.statePrompt === "string" && /\.gexf/i.test(this.statePrompt)) {
                            this.statePrompt = safeGexfStatePrompt;
                        }
                    } else if (this._activeGexfSubgraphStatePrompt) {
                        this._activeGexfSubgraphStatePrompt = null;
                    }
                    return origHandleSetStatePrompt.apply(this, arguments);
                };
                panel._gexfStatePromptGuardInstalled = true;
            }
        },

        sendQuestionToCopilot: function(questionText, subgraphContext, startNewSession, selectionMeta) {
            var _self = this;
            var isLoggedIn = Boolean(window.App && window.App.authorizationToken && window.App.user && window.App.user.l_id);
            var chatBtn = this.findCopilotChatButton();
            if (!isLoggedIn) {
                if (chatBtn && typeof chatBtn._showLoginPrompt === "function") {
                    chatBtn._showLoginPrompt();
                } else {
                    Topic.publish("/login");
                }
                return;
            }
            if (!chatBtn) {
                Topic.publish("/Notification", { message: "BV-BRC Copilot is still initializing. Please try again in a moment." });
                return;
            }

            var meta = (selectionMeta && typeof selectionMeta === "object")
                ? selectionMeta
                : { fileName: String(selectionMeta || "synteny_subgraph.txt") };
            var qTrim = String(questionText || "").trim();
            var ctxTrim = String(subgraphContext || "").trim();
            var seq = meta.seq || (this._copilotAttachSeq || 1);
            var selLabel = String(meta.label || "").trim();
            var nodeCount = (typeof meta.nodes === "number") ? meta.nodes : null;
            var edgeCount = (typeof meta.edges === "number") ? meta.edges : null;
            var isCompact = Boolean(meta.isCompact);

            var countDesc = (nodeCount !== null && edgeCount !== null)
                ? (nodeCount + " node" + (nodeCount === 1 ? "" : "s") + ", " + edgeCount + " edge" + (edgeCount === 1 ? "" : "s"))
                : "";
            var tagParts = ["Synteny selection #" + seq];
            if (selLabel && selLabel !== "Current Selection") {
                tagParts.push(": " + selLabel);
            }
            if (countDesc) {
                tagParts.push(" \u2014 " + countDesc);
            }
            var selectionTag = "[" + tagParts.join("") + "]";

            var fallbackInlinePrompt = (qTrim && ctxTrim)
                ? (qTrim + "\n\n---\n" + ctxTrim)
                : (qTrim || ctxTrim);

            var wasControllerReady = Boolean(chatBtn.controllerPanel && chatBtn.controllerPanel.domNode);
            var hadSavedSession = false;
            try {
                hadSavedSession = Boolean(window.localStorage && localStorage.getItem("copilot-current-session-id"));
            } catch (e) {}

            // Open / unhide the full floating Copilot chat window
            if (!wasControllerReady) {
                chatBtn._openSmallChat();
                chatBtn.chatOpen = true;
                if (typeof chatBtn.updateState === "function") chatBtn.updateState(true);
            } else {
                chatBtn._showControllerPanel();
                chatBtn.chatOpen = true;
                if (typeof chatBtn.updateState === "function") chatBtn.updateState(true);
            }

            var deliverToPanel = function(panel) {
                if (!panel || !panel.inputWidget) return;
                if (typeof panel.setActive === "function") panel.setActive(true);
                if (typeof chatBtn._showControllerPanel === "function") chatBtn._showControllerPanel();
                _self.sanitizeCopilotPanelForGexf(panel);

                var deliverPrompt = function() {
                    var inputW = panel.inputWidget;
                    if (!inputW) return;

                    inputW._pendingPlanStepInput = null;

                    if (inputW.isSubmitting) {
                        Topic.publish("/Notification", {
                            message: "Copilot is currently answering another query. Please wait for it to finish or click Stop."
                        });
                        return;
                    }

                    // Remove any stale gexf_subgraph attachment chips without touching user-uploaded files
                    if (Array.isArray(inputW.attachedFiles) && inputW.attachedFiles.length > 0) {
                        inputW.attachedFiles = inputW.attachedFiles.filter(function(f) {
                            return f && !(f.sourceTag === "gexf_subgraph" || /^synteny_subgraph_/i.test(f.name || ""));
                        });
                        if (typeof inputW._renderAttachmentChips === "function") {
                            inputW._renderAttachmentChips();
                        }
                    }

                    var promptToSet = fallbackInlinePrompt;
                    if (ctxTrim) {
                        var clampedCtx = _self.clampCopilotSubgraphForPageContext(ctxTrim, 120 * 1024);
                        var subgraphStatePrompt =
                            "Interactive Panaconda Synteny Graph in the BV-BRC Synteny Graph viewer.\n" +
                            "Active Synteny Selection (#" + seq + "): " + (selLabel || "Current Selection") +
                            (countDesc ? (" (" + countDesc + (isCompact ? ", auto-compact format" : "") + ")") : "") + "\n\n" +
                            "Instructions for answering questions about this Synteny Selection:\n" +
                            "- The full selected synteny subgraph (## Nodes table, topology/path connectivity, protein families, functional annotations, feature IDs, genomes/contigs, and structural variation tags) is provided directly below in this page context.\n" +
                            "- Answer directly from this subgraph context whenever the annotations and topology below already answer the question; do NOT attempt to fetch or parse a raw .gexf workspace file.\n" +
                            "- Prioritize THIS active selection (#" + seq + ") over any subgraphs discussed in earlier turns unless the user asks to compare them.\n" +
                            "- You MAY call BV-BRC data or literature tools (e.g. search_data on genome_feature, sp_gene, pathway, subsystem, genome_amr, search_literature, or create_group) when the user asks for additional biological metadata, literature, or workspace groups beyond what is listed below.\n\n" +
                            clampedCtx;

                        panel._activeGexfSubgraphStatePrompt = subgraphStatePrompt;
                        panel.statePrompt = subgraphStatePrompt;
                        if (typeof inputW.setStatePrompt === "function") {
                            inputW.setStatePrompt(subgraphStatePrompt);
                        } else {
                            inputW.statePrompt = subgraphStatePrompt;
                        }
                        _self.sanitizeCopilotPanelForGexf(panel);
                        promptToSet = selectionTag + "\n" + (qTrim || "Analyze this synteny subgraph selection.");
                    } else {
                        _self.sanitizeCopilotPanelForGexf(panel);
                    }

                    inputW._setInputTextValue(promptToSet);
                    if (typeof inputW._handleSubmitStream === "function" && inputW.copilotApi) {
                        inputW._handleSubmitStream({ target_agent: "data" });
                    } else if (inputW.submitButton && typeof inputW.submitButton.onClick === "function") {
                        inputW.submitButton.onClick();
                    }
                };

                if (startNewSession && panel.copilotApi && typeof panel.copilotApi.createAndRegisterSession === "function") {
                    panel.copilotApi.createAndRegisterSession("New Chat").then(function(result) {
                        var newSid = (result && result.session_id) ? result.session_id : null;
                        if (newSid) {
                            if (panel.inputWidget && panel.inputWidget.startNewChat) panel.inputWidget.startNewChat();
                            if (panel.displayWidget && panel.displayWidget.startNewChat) panel.displayWidget.startNewChat();
                            if (panel.titleWidget && panel.titleWidget.startNewChat) panel.titleWidget.startNewChat(newSid);
                            if (panel.changeSessionId) panel.changeSessionId(newSid);
                            if (panel.inputWidget) {
                                panel.inputWidget.new_chat = true;
                                panel.inputWidget.session_registered = true;
                            }
                            if (window.App && window.App.chatSessionsStore) {
                                window.App.chatSessionsStore.addSession({
                                    session_id: newSid,
                                    title: "New Chat",
                                    created_at: Date.now()
                                });
                            }
                            Topic.publish("reloadUserSessions", { highlightSessionId: newSid });
                        }
                        deliverPrompt();
                    }, function() {
                        deliverPrompt();
                    });
                } else {
                    deliverPrompt();
                }
            };

            // Wait for ChatSessionContainer creation & _initialized Deferred
            // (plus 140ms on first open for ChatSessionOptionsBar's 100ms default-model publish,
            //  or 560ms when restoring saved session messages)
            var attempts = 0;
            var maxAttempts = 150;
            var waitForController = function() {
                attempts++;
                var panel = chatBtn.controllerPanel;
                if (panel && panel._initialized) {
                    when(panel._initialized, function() {
                        var settleDelay = !wasControllerReady ? (hadSavedSession ? 560 : 140) : 0;
                        if (settleDelay > 0) {
                            setTimeout(function() { deliverToPanel(panel); }, settleDelay);
                        } else {
                            deliverToPanel(panel);
                        }
                    });
                    return;
                }
                if (attempts < maxAttempts) {
                    setTimeout(waitForController, 60);
                } else {
                    Topic.publish("/Notification", { message: "Unable to open BV-BRC Copilot chat window. Please try clicking the chat icon directly." });
                }
            };
            waitForController();
        },

        syncSelectToolbarUI: function(button) {
            if (!window.GexfJS || !GexfJS.params) return;
            var isActive = Boolean(GexfJS.params.boxSelectMode);
            var tool = GexfJS.params.selectTool || this.customSelectTool || "box";
            var radius = Math.max(6, Math.min(80, parseInt(GexfJS.params.brushRadius || this.customBrushRadius || 22, 10) || 22));
            var isErase = Boolean(GexfJS.params.brushEraseMode);

            var tb = document.getElementById("gexf-select-toolbar");
            if (tb) {
                tb.style.display = isActive ? "flex" : "none";
                tb.style.borderLeftColor = (tool === "strand") ? "#0284c7" : (isErase && tool === "brush" ? "#dc2626" : "#8e24aa");
            }

            var btnBox = document.getElementById("gexf-sel-tool-box");
            var btnBrush = document.getElementById("gexf-sel-tool-brush");
            var btnStrand = document.getElementById("gexf-sel-tool-strand");
            if (btnBox) btnBox.className = "gexf-sel-btn" + (tool === "box" ? " active" : "");
            if (btnBrush) btnBrush.className = "gexf-sel-btn" + (tool === "brush" ? " active" : "");
            if (btnStrand) btnStrand.className = "gexf-sel-btn" + (tool === "strand" ? " strand-active" : "");

            var brushCtrls = document.getElementById("gexf-brush-controls");
            if (brushCtrls) {
                brushCtrls.style.display = (tool === "brush") ? "inline-flex" : "none";
            }

            var eraseBtn = document.getElementById("gexf-brush-erase-btn");
            if (eraseBtn) {
                eraseBtn.className = isErase ? "erase-active" : "";
                eraseBtn.innerHTML = isErase ? "&minus; Erase" : "+ Paint";
            }

            var sizeSlider = document.getElementById("gexf-brush-size");
            if (sizeSlider && String(sizeSlider.value) !== String(radius)) {
                sizeSlider.value = String(radius);
            }
            var sizeVal = document.getElementById("gexf-brush-size-val");
            if (sizeVal) {
                sizeVal.textContent = radius + "px";
            }

            var hintEl = document.getElementById("gexf-select-hint");
            if (hintEl) {
                if (tool === "brush") {
                    hintEl.innerHTML = "Click/drag to paint &middot; Alt erase &middot; [ ] size &middot; Space pan";
                } else if (tool === "strand") {
                    hintEl.innerHTML = "Click segment to toggle &middot; Alt remove &middot; Drag to pan";
                } else {
                    hintEl.innerHTML = "Drag box &middot; Shift add &middot; Alt subtract &middot; Space pan";
                }
            }

            var selCount = Array.isArray(this.multiSelectedNodeIndices) ? this.multiSelectedNodeIndices.length : 0;
            if (selCount === 0 && typeof GexfJS.params.currentNode === "number" && GexfJS.params.currentNode >= 0) {
                selCount = 1;
            }
            var countBadge = document.getElementById("gexf-sel-count-badge");
            if (countBadge) {
                if (selCount > 0) {
                    countBadge.style.display = "inline-block";
                    countBadge.textContent = selCount + " sel";
                } else {
                    countBadge.style.display = "none";
                }
            }
            var clearBtn = document.getElementById("gexf-sel-clear-btn");
            if (clearBtn) {
                clearBtn.style.display = selCount > 0 ? "inline-block" : "none";
            }

            var curStyle = "default";
            if (GexfJS.spacePanActive) {
                curStyle = GexfJS.dragOn ? "grabbing" : "grab";
            } else if (isActive) {
                curStyle = (tool === "strand")
                    ? ((GexfJS.params.activeNode !== -1 && typeof GexfJS.params.activeNode === "number") ? "pointer" : "default")
                    : "crosshair";
            }
            var carte = document.getElementById("carte");
            if (carte) carte.style.cursor = curStyle;
            document.body.style.cursor = curStyle;

            var btnNode = button || (this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.BoxSelect && this.selectionActionBar._actions.BoxSelect.button);
            if (btnNode) {
                domStyle.set(btnNode, {
                    background: isActive ? "rgba(142, 36, 170, 0.28)" : "",
                    borderRadius: isActive ? "4px" : "",
                    boxShadow: isActive ? "inset 0 0 0 1px #8e24aa" : ""
                });
            }

            if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
        },

        startup: function(){
            if (this._started){ return; }
            this.inherited(arguments);
            
            // Bind resize to the window to handle outer layout changes
            this._resizeHandle = on(window, 'resize', lang.hitch(this, function(){ this.resize(); }));

            // Bind keyboard shortcuts for SELECT tools ([ / ] brush radius, Space temporary pan, Esc exit SELECT mode)
            this._selectKeyHandles = [
                on(document, 'keydown', lang.hitch(this, function(evt) {
                    if (!window.GexfJS || !GexfJS.params || !GexfJS.params.boxSelectMode) return;
                    var tgt = evt.target || evt.srcElement;
                    var tag = tgt && tgt.tagName ? tgt.tagName.toUpperCase() : "";
                    var isTextInput = (
                        tag === "TEXTAREA" ||
                        tag === "SELECT" ||
                        Boolean(tgt && tgt.isContentEditable) ||
                        (tag === "INPUT" && tgt.type !== "range" && tgt.type !== "button" && tgt.type !== "checkbox")
                    );
                    if (isTextInput) return;

                    if (evt.code === "Space" || evt.key === " " || evt.keyCode === 32) {
                        evt.preventDefault();
                        if (!GexfJS.spacePanActive) {
                            GexfJS.spacePanActive = true;
                            this.syncSelectToolbarUI();
                        }
                    } else if ((evt.key === "[" || evt.key === "]") && GexfJS.params.selectTool === "brush") {
                        evt.preventDefault();
                        var curR = parseInt(GexfJS.params.brushRadius || 22, 10) || 22;
                        var delta = (evt.key === "[") ? -4 : 4;
                        var nextR = Math.max(6, Math.min(80, curR + delta));
                        if (window.setGexfBrushRadius) {
                            window.setGexfBrushRadius(nextR);
                        }
                    } else if (evt.key === "Escape" || evt.keyCode === 27) {
                        var ac = document.getElementById("autocomplete");
                        if (ac && ac.offsetParent !== null) return;
                        if (window.setGexfSelectMode) {
                            window.setGexfSelectMode(false);
                        }
                    }
                })),
                on(document, 'keyup', lang.hitch(this, function(evt) {
                    if (!window.GexfJS) return;
                    if (evt.code === "Space" || evt.key === " " || evt.keyCode === 32) {
                        if (GexfJS.spacePanActive) {
                            GexfJS.spacePanActive = false;
                            this.syncSelectToolbarUI();
                        }
                    } else if (evt.key === "Alt" || evt.keyCode === 18) {
                        if (GexfJS.altKeyHeld) {
                            GexfJS.altKeyHeld = false;
                            if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                        }
                    }
                })),
                on(window, 'blur', lang.hitch(this, function() {
                    if (!window.GexfJS) return;
                    var changed = Boolean(GexfJS.spacePanActive || GexfJS.altKeyHeld);
                    GexfJS.spacePanActive = false;
                    GexfJS.altKeyHeld = false;
                    if (changed) {
                        this.syncSelectToolbarUI();
                    }
                }))
            ];
            
            if (this.treePane) this.treePane.startup();
            this.itemDetailPanel.startup();
            this.selectionActionBar.startup();
            
            this.onSetState("state", null, this.state);
        },
        
        destroy: function(){
            // Clear resize listeners, keyboard handlers, and rendering timers
            if (this._resizeHandle){ this._resizeHandle.remove(); }
            if (Array.isArray(this._selectKeyHandles)) {
                this._selectKeyHandles.forEach(function(h) { if (h && h.remove) h.remove(); });
                this._selectKeyHandles = null;
            }
            if (window.GexfJS && GexfJS.timeRefresh) { clearInterval(GexfJS.timeRefresh); }
            if (this.phyloTree) {
                try { this.phyloTree.destroy(); } catch (e) {}
                this.phyloTree = null;
            }

            if (this._copyMenuAutoCloseTimer) { clearTimeout(this._copyMenuAutoCloseTimer); this._copyMenuAutoCloseTimer = null; }
            if (this._copyFeedbackTimer) { clearTimeout(this._copyFeedbackTimer); this._copyFeedbackTimer = null; }
            if (this._copilotOutsideClickHandle) { this._copilotOutsideClickHandle.remove(); this._copilotOutsideClickHandle = null; }

            // Cleanly close and destroy TooltipDialog popups so no duplicate DOM IDs remain in document.body
            ["colorMenu", "visualsMenu", "labelMenu", "copyMenu", "copilotMenu"].forEach(lang.hitch(this, function(menuKey) {
                if (this[menuKey]) {
                    try { popup.close(this[menuKey]); } catch (e) {}
                    try { this[menuKey].destroyRecursive(); } catch (e) {}
                    this[menuKey] = null;
                }
            }));
            
            // --- START PRIORITY 1 CLEANUP ---
            
            // 1. Physically remove all legacy CSS and JS tags from the browser <head>
            var deps = document.querySelectorAll('[data-gexf-dep="true"]');
            for (var i = 0; i < deps.length; i++) {
                if (deps[i].parentNode) {
                    deps[i].parentNode.removeChild(deps[i]);
                }
            }

            // 2. Restore the original BV-BRC jQuery so the rest of the site works perfectly
            if (typeof originalJQuery !== 'undefined') window.jQuery = originalJQuery;
            if (typeof original$ !== 'undefined') window.$ = original$;

            // 3. Nuke the legacy global namespace to free up browser memory
            window.GexfJS = undefined;
            window.startGraphViewer = undefined;
            
            // 4. Clean up our custom monkey-patched global functions
            window.displayNode = undefined;
            window.highlightSpecial = undefined;
            window.removePin = undefined;
            window.openPinColorMenu = undefined;
            window.doHighlightPath = undefined;
            window.toggleMutePins = undefined;
            window.toggleMuteDefaultColors = undefined;
            window.toggleGenomeFilter = undefined;
            window.toggleContigFilter = undefined;
            window.resetManifestFilter = undefined;
            window.onGenomeDetailsToggle = undefined;
            window.onGuideDetailsToggle = undefined;
            window.selectPhenomenonLocus = undefined;
            window.stepPhenomenonLocus = undefined;
            window.inspectNodeFromLocus = undefined;
            window.restorePhenomenonContext = undefined;
            window.setLocusFilterMode = undefined;
            window.toggleLocusGenomeSpotlight = undefined;
            window.onBoxSelectNodes = undefined;
            window.onModifyNodeSelection = undefined;
            window.setGexfSelectMode = undefined;
            window.setGexfSelectTool = undefined;
            window.toggleGexfBrushErase = undefined;
            window.setGexfBrushRadius = undefined;
            window.onAdditiveNodeClick = undefined;
            window.removeNodeFromSelection = undefined;

            // 5. Reset the module loader flag!
            // This guarantees that if the user clicks back to the graph later, 
            // the dependencies will be freshly injected and the legacy jQuery will be re-established.
            scriptsReady = false; 
            
            // --- END PRIORITY 1 CLEANUP ---

            this.inherited(arguments);
        },

        onSetState: function(attr, oldVal, state){
            if (!state || !state.search) return;
            var params = new URLSearchParams(state.search);
            var workspacePath = params.get('path');
            if (workspacePath) { this.loadAndRender(workspacePath); }
        },

        loadAndRender: function(path) {
            this.path = path;
            loadGexfDependencies(lang.hitch(this, function() {
                this.viewerPane.set("content", "<div style='padding:20px;'><i class='fa fa-spinner fa-spin'></i> Loading GEXF file...</div>");
                
                WorkspaceManager.getObject(this.path, false).then(
                    // Success Callback
                    lang.hitch(this, function(res){
                        if (res && res.data){
                            this.viewerPane.set("content", this.graphTemplateString);
                            setTimeout(lang.hitch(this, function() { this.renderGraph(res.data); }), 50);
                        } else {
                            this.viewerPane.set("content", "<div style='padding:20px; color:red;'>Error: File is empty or invalid.</div>");
                        }
                    }),
                    // --- NEW: Error Callback ---
                    lang.hitch(this, function(err) {
                        console.error("Workspace Fetch Error:", err);
                        this.viewerPane.set("content", "<div style='padding:20px; color:#d9534f;'><b>Workspace Error:</b> Could not retrieve file. The server may be experiencing issues or the file is too large to process.<br><br><i>" + err + "</i></div>");
                    })
                    // ---------------------------
                );
            }));
        },

        rebuildPinnedElements: function() {
            if (!window.GexfJS) return;
            GexfJS.params.pinnedElements = {};
            if (!GexfJS.params.pinsMuted && GexfJS.params.userPins) {
                Object.keys(GexfJS.params.userPins).forEach(function(pinName) {
                    var pinObj = GexfJS.params.userPins[pinName];
                    Object.keys(pinObj.elements).forEach(function(elId) {
                        GexfJS.params.pinnedElements[elId] = pinObj.color;
                    });
                });
            }
            if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel; 
        },

        setActiveColorLayer: function(mode) {
            if (!window.GexfJS || !GexfJS.params) return;
            var hasPins = Boolean(GexfJS.params.userPins && Object.keys(GexfJS.params.userPins).length > 0);
            var usePins = (mode === 'pins' && hasPins);
            GexfJS.params.pinsMuted = !usePins;
            GexfJS.params.muteDefaultColors = usePins;
            if (this.visualsMenuDiv) {
                var hmRow = this.visualsMenuDiv.querySelector('#gexfHeatmapEdgesRow');
                if (hmRow) {
                    hmRow.style.display = GexfJS.params.muteDefaultColors ? 'none' : 'flex';
                }
            }
            this.rebuildPinnedElements();
        },

        getCnvClassification: function() {
            if (!window.GexfJS || !GexfJS.graph || !GexfJS.graph.nodeList) {
                return { localNodes: {}, fragNodes: {}, remoteNodes: {}, localClusterCount: 0, fragClusterCount: 0, remoteClusterCount: 0 };
            }
            if (this._phenomenonDataCache && this._phenomenonDataCache._cnvClass) {
                return this._phenomenonDataCache._cnvClass;
            }

            var nodeList = GexfJS.graph.nodeList || [];
            var edgeList = GexfJS.graph.edgeList || [];
            var cnvIdAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['cnv_cluster_id'];
            var remoteAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['remote_cnv'];
            var repAmbigAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['repeat_ambiguity'];
            var repFragAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['repeat_ambiguity_fragmentation'];
            var conflictAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['conflict'];

            var localNodes = {};
            var fragNodes = {};
            var remoteNodes = {};
            var localClusters = {};
            var fragClusters = {};
            var remoteClusters = {};

            // Build undirected adjacency and partition cnv_cluster_id groups into spatially localized sub-components (<= 4 hops)
            var adj = {};
            var fragJuncNodes = {};
            var fragJuncEdgeAttr = GexfJS._edge_attr_value && GexfJS._edge_attr_value['repeat_fragmentation_junction'];
            var fragJuncEdges = (typeof fragJuncEdgeAttr !== 'undefined' && GexfJS.path_highlights && GexfJS.path_highlights[fragJuncEdgeAttr] && GexfJS.path_highlights[fragJuncEdgeAttr]['true'])
                ? GexfJS.path_highlights[fragJuncEdgeAttr]['true']
                : {};

            edgeList.forEach(function(e) {
                var sn = nodeList[e.source];
                var tn = nodeList[e.target];
                if (!sn || !tn) return;
                if (!adj[sn.id]) adj[sn.id] = {};
                if (!adj[tn.id]) adj[tn.id] = {};
                adj[sn.id][tn.id] = true;
                adj[tn.id][sn.id] = true;
                if (fragJuncEdges[e.id]) {
                    fragJuncNodes[sn.id] = true;
                    fragJuncNodes[tn.id] = true;
                }
            });

            var nodeById = {};
            var byCnv = {};
            nodeList.forEach(function(node) {
                nodeById[node.id] = node;
                var attrs = node.attributes || {};
                var cVal = (typeof cnvIdAttr !== 'undefined' && attrs[cnvIdAttr] != null) ? String(attrs[cnvIdAttr]).trim() : '';
                if (cVal && cVal !== '0' && cVal !== 'None') {
                    if (!byCnv[cVal]) byCnv[cVal] = [];
                    byCnv[cVal].push(node.id);
                }
                if (typeof remoteAttr !== 'undefined') {
                    var hasCnv = (cVal !== '' && cVal !== '0' && cVal !== 'None');
                    if (typeof repAmbigAttr !== 'undefined' && String(attrs[repAmbigAttr]).toLowerCase() === 'true') {
                        localNodes[node.id] = true;
                        if (hasCnv) localClusters[cVal] = true;
                    }
                } else if (typeof conflictAttr !== 'undefined' && String(attrs[conflictAttr]) === '3') {
                    fragNodes[node.id] = true;
                }
            });

            Object.keys(byCnv).forEach(function(cVal) {
                var nlist = byCnv[cVal];
                var clusterGenCopies = {};
                nlist.forEach(function(nid) {
                    var n = nodeById[nid];
                    var fmap = (n && n.featureMap) ? n.featureMap : {};
                    for (var gid in fmap) {
                        if (gid === 'info') continue;
                        var cMap = fmap[gid];
                        if (cMap && typeof cMap === 'object') {
                            for (var sid in cMap) {
                                var fArr = cMap[sid];
                                clusterGenCopies[gid] = (clusterGenCopies[gid] || 0) + (Array.isArray(fArr) ? fArr.length : 1);
                            }
                        }
                    }
                });
                var hasMultiCopyInCluster = Object.keys(clusterGenCopies).some(function(g) { return clusterGenCopies[g] > 1; });
                if (!hasMultiCopyInCluster) return;

                var parent = {};
                var inCluster = {};
                nlist.forEach(function(nid) {
                    parent[nid] = nid;
                    inCluster[nid] = true;
                });
                var find = function(x) {
                    while (parent[x] !== x) {
                        parent[x] = parent[parent[x]];
                        x = parent[x];
                    }
                    return x;
                };
                // Union cluster nodes within <= 4 hops in the graph
                nlist.forEach(function(startId) {
                    var q = [{ id: startId, d: 0 }];
                    var seen = {};
                    seen[startId] = true;
                    for (var qi = 0; qi < q.length; qi++) {
                        var item = q[qi];
                        if (item.d >= 4) continue;
                        var nbrs = adj[item.id] || {};
                        for (var nb in nbrs) {
                            if (!seen[nb]) {
                                seen[nb] = true;
                                if (inCluster[nb]) {
                                    var ra = find(startId), rb = find(nb);
                                    if (ra !== rb) parent[ra] = rb;
                                }
                                q.push({ id: nb, d: item.d + 1 });
                            }
                        }
                    }
                });

                var subcomps = {};
                nlist.forEach(function(nid) {
                    var r = find(nid);
                    if (!subcomps[r]) subcomps[r] = [];
                    subcomps[r].push(nid);
                });

                var scKeys = Object.keys(subcomps);
                var genomeSubcomps = {};
                scKeys.forEach(function(rk) {
                    var scNodes = subcomps[rk];
                    var scCopies = {};
                    var scContigs = {};
                    scNodes.forEach(function(nid) {
                        var n = nodeById[nid];
                        var fmap = (n && n.featureMap) ? n.featureMap : {};
                        for (var gid in fmap) {
                            if (gid === 'info') continue;
                            var cMap = fmap[gid];
                            if (cMap && typeof cMap === 'object') {
                                if (!genomeSubcomps[gid]) genomeSubcomps[gid] = {};
                                genomeSubcomps[gid][rk] = true;
                                if (!scContigs[gid]) scContigs[gid] = {};
                                for (var sid in cMap) {
                                    scContigs[gid][sid] = true;
                                    var fArr = cMap[sid];
                                    scCopies[gid] = (scCopies[gid] || 0) + (Array.isArray(fArr) ? fArr.length : 1);
                                }
                            }
                        }
                    });
                    if (typeof remoteAttr === 'undefined') {
                        if (Object.keys(scCopies).some(function(g) { return scCopies[g] > 1; })) {
                            localClusters[cVal] = true;
                            scNodes.forEach(function(nid) { localNodes[nid] = true; });
                        }
                    }
                    var scGenKeys = Object.keys(scContigs);
                    var hasMultiContigGen = scGenKeys.some(function(g) { return Object.keys(scContigs[g]).length > 1; });
                    var hasSingleContigGen = scGenKeys.some(function(g) { return Object.keys(scContigs[g]).length === 1; });
                    if (hasMultiContigGen && hasSingleContigGen) {
                        fragClusters[cVal] = true;
                        scNodes.forEach(function(nid) { fragNodes[nid] = true; });
                    }
                });

                var hasGenomeAcrossMultipleSubcomps = scKeys.length > 1 && Object.keys(genomeSubcomps).some(function(g) {
                    return Object.keys(genomeSubcomps[g]).length > 1;
                });
                if (hasGenomeAcrossMultipleSubcomps) {
                    remoteClusters[cVal] = true;
                    nlist.forEach(function(nid) { remoteNodes[nid] = true; });
                }
            });

            var res = {
                localNodes: localNodes,
                fragNodes: fragNodes,
                remoteNodes: remoteNodes,
                localClusterCount: Object.keys(localClusters).length,
                fragClusterCount: Object.keys(fragClusters).length,
                remoteClusterCount: Object.keys(remoteClusters).length
            };
            if (!this._phenomenonDataCache) this._phenomenonDataCache = {};
            this._phenomenonDataCache._cnvClass = res;
            return res;
        },

        getContigPolarities: function() {
            if (!window.GexfJS || !GexfJS.graph || !GexfJS.graph.nodeList || !GexfJS.graph.edgeList) {
                return {};
            }
            if (this._phenomenonDataCache && this._phenomenonDataCache._contigPolarities) {
                return this._phenomenonDataCache._contigPolarities;
            }

            var invEdgeAttr = GexfJS._edge_attr_value && GexfJS._edge_attr_value['inverted_block'];
            var invNodeAttr = GexfJS._node_attr_value && GexfJS._node_attr_value['inverted_block'];

            var getNodeContigMap = function(nodeObj) {
                if (!nodeObj || !nodeObj.featureMap) return {};
                if (nodeObj._cachedContigPos) return nodeObj._cachedContigPos;
                var map = {};
                for (var gKey in nodeObj.featureMap) {
                    if (gKey === 'info' || gKey === 'md5' || gKey === 'start' || gKey === 'end') continue;
                    var cMap = nodeObj.featureMap[gKey];
                    if (!cMap || typeof cMap !== 'object') continue;
                    for (var sid in cMap) {
                        var fArr = cMap[sid];
                        if (!fArr || !fArr.length) continue;
                        var peg = null;
                        var m = String(fArr[0]).match(/(\d+)$/);
                        if (m) peg = parseInt(m[1], 10);
                        var pos = peg;
                        if (nodeObj.featureMap.info && nodeObj.featureMap.info[gKey] && nodeObj.featureMap.info[gKey][sid] &&
                            nodeObj.featureMap.info[gKey][sid][0] && typeof nodeObj.featureMap.info[gKey][sid][0].start !== 'undefined') {
                            var st = parseInt(nodeObj.featureMap.info[gKey][sid][0].start, 10);
                            if (!isNaN(st)) pos = st;
                        }
                        if (pos !== null) {
                            map[sid] = { gid: gKey, pos: pos, peg: peg };
                        }
                    }
                }
                nodeObj._cachedContigPos = map;
                return map;
            };

            var pairVotes = {};
            var contigWeight = {};
            var edgeFwdVotes = {};
            var ftAttrId = GexfJS._edge_attr_value && GexfJS._edge_attr_value['flow_targets'];

            GexfJS.graph.edgeList.forEach(function(e) {
                var uNode = GexfJS.graph.nodeList[e.source];
                var vNode = GexfJS.graph.nodeList[e.target];
                if (!uNode || !vNode) return;

                var isInv = false;
                if (typeof invEdgeAttr !== 'undefined' && e.attributes && String(e.attributes[invEdgeAttr]).toLowerCase() === 'true') isInv = true;
                if (typeof invNodeAttr !== 'undefined') {
                    if (uNode.attributes && String(uNode.attributes[invNodeAttr]).toLowerCase() === 'true') isInv = true;
                    if (vNode.attributes && String(vNode.attributes[invNodeAttr]).toLowerCase() === 'true') isInv = true;
                }
                var w = isInv ? 1 : 100;

                // Lock consensus replicon polarity sign directly to Panaconda's directed PS-graph flow_targets when present
                var ftSign = 0;
                if (typeof ftAttrId !== 'undefined' && e.attributes && e.attributes[ftAttrId]) {
                    var ftHasU = false, ftHasV = false;
                    var uIdStr = String(uNode.id), vIdStr = String(vNode.id);
                    String(e.attributes[ftAttrId]).split(',').forEach(function(tok) {
                        var clean = tok.replace(/"/g, '').trim();
                        if (clean === vIdStr) ftHasV = true;
                        if (clean === uIdStr) ftHasU = true;
                    });
                    if (ftHasV !== ftHasU) {
                        ftSign = ftHasV ? 1 : -1;
                    }
                }

                var uMap = getNodeContigMap(uNode);
                var vMap = getNodeContigMap(vNode);
                var dirs = {};
                for (var sid in uMap) {
                    if (!vMap[sid]) continue;
                    var uEntry = uMap[sid];
                    var vEntry = vMap[sid];
                    if (uEntry.pos === vEntry.pos) continue;
                    if (uEntry.peg !== null && vEntry.peg !== null && Math.abs(vEntry.peg - uEntry.peg) > 15) continue;
                    var dVal = (vEntry.pos > uEntry.pos) ? 1 : -1;
                    dirs[sid] = dVal;
                    contigWeight[sid] = (contigWeight[sid] || 0) + (isInv ? 1 : 10);
                    edgeFwdVotes[sid] = (edgeFwdVotes[sid] || 0) + (ftSign !== 0 ? (dVal * ftSign * 1000) : (dVal * w));
                }

                var cList = Object.keys(dirs).sort();
                for (var i = 0; i < cList.length; i++) {
                    var ca = cList[i];
                    if (!pairVotes[ca]) pairVotes[ca] = {};
                    for (var j = i + 1; j < cList.length; j++) {
                        var cb = cList[j];
                        if (!pairVotes[cb]) pairVotes[cb] = {};
                        var prod = dirs[ca] * dirs[cb] * w;
                        pairVotes[ca][cb] = (pairVotes[ca][cb] || 0) + prod;
                        pairVotes[cb][ca] = (pairVotes[cb][ca] || 0) + prod;
                    }
                }
            });

            var contigPol = {};
            var allContigs = Object.keys(contigWeight).sort(function(a, b) {
                var diff = (contigWeight[b] || 0) - (contigWeight[a] || 0);
                return diff !== 0 ? diff : a.localeCompare(b);
            });

            allContigs.forEach(function(seed) {
                if (contigPol[seed]) return;
                contigPol[seed] = ((edgeFwdVotes[seed] || 0) >= 0) ? 1 : -1;
                var assigned = [seed];
                while (true) {
                    var bestC = null;
                    var bestSc = 0;
                    var bestP = 1;
                    for (var ai = 0; ai < assigned.length; ai++) {
                        var u = assigned[ai];
                        var nbs = pairVotes[u] || {};
                        for (var v in nbs) {
                            if (contigPol[v]) continue;
                            var sc = 0;
                            for (var bi = 0; bi < assigned.length; bi++) {
                                var a = assigned[bi];
                                sc += ((pairVotes[v] && pairVotes[v][a]) || 0) * contigPol[a];
                            }
                            if (Math.abs(sc) > Math.abs(bestSc)) {
                                bestSc = sc;
                                bestC = v;
                                bestP = (sc >= 0) ? 1 : -1;
                            }
                        }
                    }
                    if (!bestC) break;
                    contigPol[bestC] = bestP;
                    assigned.push(bestC);
                }
            });

            if (!this._phenomenonDataCache) this._phenomenonDataCache = {};
            this._phenomenonDataCache._contigPolarities = contigPol;
            return contigPol;
        },

        initEdgeFlowDirections: function() {
            if (!window.GexfJS || !GexfJS.graph || !GexfJS.graph.nodeList || !GexfJS.graph.edgeList) return;
            var ftAttrId = GexfJS._edge_attr_value && GexfJS._edge_attr_value['flow_targets'];
            var contigPol = this.getContigPolarities();

            var getNodeContigEntries = function(nodeObj) {
                if (!nodeObj || !nodeObj.featureMap) return {};
                if (nodeObj._cachedFlowEntries) return nodeObj._cachedFlowEntries;
                var map = {};
                for (var gKey in nodeObj.featureMap) {
                    if (gKey === 'info' || gKey === 'md5' || gKey === 'start' || gKey === 'end') continue;
                    var cMap = nodeObj.featureMap[gKey];
                    if (!cMap || typeof cMap !== 'object') continue;
                    for (var sid in cMap) {
                        var fArr = cMap[sid];
                        if (!fArr || !fArr.length) continue;
                        var infoList = (nodeObj.featureMap.info && nodeObj.featureMap.info[gKey] && nodeObj.featureMap.info[gKey][sid])
                            ? nodeObj.featureMap.info[gKey][sid]
                            : null;
                        var entries = [];
                        for (var fi = 0; fi < fArr.length; fi++) {
                            var peg = null;
                            var m = String(fArr[fi]).match(/(\d+)$/);
                            if (m) peg = parseInt(m[1], 10);
                            var pos = peg;
                            if (infoList && infoList[fi] && typeof infoList[fi].start !== 'undefined') {
                                var st = parseInt(infoList[fi].start, 10);
                                if (!isNaN(st)) pos = st;
                            }
                            if (pos !== null) {
                                entries.push({ pos: pos, peg: peg, gid: gKey });
                            }
                        }
                        if (entries.length > 0) {
                            map[sid] = entries;
                        }
                    }
                }
                nodeObj._cachedFlowEntries = map;
                return map;
            };

            GexfJS.graph.edgeList.forEach(function(e) {
                var uNode = GexfJS.graph.nodeList[e.source];
                var vNode = GexfJS.graph.nodeList[e.target];
                if (!uNode || !vNode) return;

                var resolvedFromFt = false;
                // 1. Exact lossless flow_targets attribute emitted by Panaconda's directed PS-graph
                if (typeof ftAttrId !== 'undefined' && e.attributes && e.attributes[ftAttrId]) {
                    var ftSet = {};
                    String(e.attributes[ftAttrId]).split(',').forEach(function(tok) {
                        var clean = tok.replace(/"/g, '').trim();
                        if (clean) ftSet[clean] = true;
                    });
                    var ftFwd = Boolean(ftSet[String(vNode.id)]);
                    var ftRev = Boolean(ftSet[String(uNode.id)]);
                    if (ftFwd || ftRev) {
                        e.hasForwardDir = ftFwd;
                        e.hasReverseDir = ftRev;
                        resolvedFromFt = true;
                    }
                }

                var uMap = getNodeContigEntries(uNode);
                var vMap = getNodeContigEntries(vNode);
                var seqKeys = (e.sequences && Object.keys(e.sequences).length > 0)
                    ? Object.keys(e.sequences)
                    : Object.keys(uMap).filter(function(sid) { return Boolean(vMap[sid]); });

                // 2. Per-contig & per-genome traversal direction bitmasks (1 = forward arrowAtT, 2 = reverse arrowAtS, 3 = both)
                //    Also serves as fallback global hasForwardDir / hasReverseDir for older GEXF files without flow_targets.
                e._seqFlowMask = {};
                e._genomeFlowMask = {};

                if (resolvedFromFt && (e.hasForwardDir !== e.hasReverseDir)) {
                    var uniMask = e.hasForwardDir ? 1 : 2;
                    seqKeys.forEach(function(sid) {
                        e._seqFlowMask[sid] = uniMask;
                        var gid = (uMap[sid] && uMap[sid][0] && uMap[sid][0].gid) || (vMap[sid] && vMap[sid][0] && vMap[sid][0].gid);
                        if (gid) e._genomeFlowMask[gid] = uniMask;
                    });
                    if (e.genomes) {
                        for (var gk in e.genomes) {
                            e._genomeFlowMask[gk] = uniMask;
                        }
                    }
                    return;
                }

                var hasFwd = false;
                var hasRev = false;
                var wrapCandidates = [];

                seqKeys.forEach(function(sid) {
                    var uList = uMap[sid];
                    var vList = vMap[sid];
                    var gid = (uList && uList[0] && uList[0].gid) || (vList && vList[0] && vList[0].gid) || null;
                    if (!uList || !vList) return;
                    var pol = (contigPol && contigPol[sid]) ? contigPol[sid] : 1;

                    var sMask = 0;
                    var bestLocalPair = null;
                    var bestLocalDist = Infinity;
                    var bestWrapPair = null;
                    var bestWrapDist = Infinity;
                    var ui, vi, ue, ve, pDist;

                    for (ui = 0; ui < uList.length; ui++) {
                        ue = uList[ui];
                        for (vi = 0; vi < vList.length; vi++) {
                            ve = vList[vi];
                            if (ue.pos === ve.pos) continue;
                            pDist = (ue.peg !== null && ve.peg !== null) ? Math.abs(ve.peg - ue.peg) : 1;
                            if (pDist <= 250) {
                                if (pDist < bestLocalDist) {
                                    bestLocalDist = pDist;
                                    bestLocalPair = { u: ue, v: ve };
                                }
                            } else if (pDist < bestWrapDist) {
                                bestWrapDist = pDist;
                                bestWrapPair = { u: ue, v: ve, pol: pol, sid: sid, gid: gid };
                            }
                        }
                    }

                    if (bestLocalPair) {
                        var d = ((bestLocalPair.v.pos > bestLocalPair.u.pos) ? 1 : -1) * pol;
                        if (d === 1) { sMask = 1; hasFwd = true; }
                        else if (d === -1) { sMask = 2; hasRev = true; }
                    }

                    if (sMask !== 0) {
                        e._seqFlowMask[sid] = sMask;
                        if (gid) e._genomeFlowMask[gid] = (e._genomeFlowMask[gid] || 0) | sMask;
                    } else if (bestWrapPair) {
                        wrapCandidates.push(bestWrapPair);
                    }
                });

                if (wrapCandidates.length > 0) {
                    wrapCandidates.forEach(function(wc) {
                        var wd = ((wc.v.pos < wc.u.pos) ? 1 : -1) * wc.pol;
                        var wMask = (wd === 1) ? 1 : ((wd === -1) ? 2 : 0);
                        if (wMask !== 0) {
                            e._seqFlowMask[wc.sid] = wMask;
                            if (wc.gid) e._genomeFlowMask[wc.gid] = (e._genomeFlowMask[wc.gid] || 0) | wMask;
                            if (!hasFwd && !hasRev) {
                                if (wd === 1) hasFwd = true;
                                else if (wd === -1) hasRev = true;
                            }
                        }
                    });
                }

                if (!resolvedFromFt) {
                    e.hasForwardDir = hasFwd;
                    e.hasReverseDir = hasRev;
                }
                var globalMask = (e.hasForwardDir ? 1 : 0) | (e.hasReverseDir ? 2 : 0);
                if (globalMask > 0) {
                    seqKeys.forEach(function(sid) {
                        var clamped = (e._seqFlowMask[sid] || 0) & globalMask;
                        e._seqFlowMask[sid] = clamped || ((globalMask === 3) ? 1 : globalMask);
                        var gid = (uMap[sid] && uMap[sid][0] && uMap[sid][0].gid) || (vMap[sid] && vMap[sid][0] && vMap[sid][0].gid);
                        if (gid) {
                            e._genomeFlowMask[gid] = ((e._genomeFlowMask[gid] || 0) | e._seqFlowMask[sid]) & globalMask;
                        }
                    });
                    if (e.genomes) {
                        for (var gk2 in e.genomes) {
                            if (!e._genomeFlowMask[gk2]) {
                                e._genomeFlowMask[gk2] = globalMask;
                            }
                        }
                    }
                }
            });
        },

        computeEdgeDirMask: function(edgeObj, seqSet, genomeSet, fallbackSeqSet) {
            if (!edgeObj) return 0;
            var gMask = (edgeObj.hasForwardDir ? 1 : 0) | (edgeObj.hasReverseDir ? 2 : 0);
            if (gMask !== 3) return gMask;
            var mask = 0;
            if (seqSet && edgeObj._seqFlowMask) {
                for (var sid in seqSet) {
                    if ((edgeObj.sequences && edgeObj.sequences[sid]) || edgeObj._seqFlowMask[sid]) {
                        mask |= (edgeObj._seqFlowMask[sid] || gMask);
                    }
                }
            }
            if (mask === 0 && genomeSet && edgeObj._genomeFlowMask) {
                for (var gid in genomeSet) {
                    if ((edgeObj.genomes && edgeObj.genomes[gid]) || edgeObj._genomeFlowMask[gid]) {
                        mask |= (edgeObj._genomeFlowMask[gid] || gMask);
                    }
                }
            }
            if (mask === 0 && fallbackSeqSet && edgeObj._seqFlowMask) {
                for (var fsid in fallbackSeqSet) {
                    if ((edgeObj.sequences && edgeObj.sequences[fsid]) || edgeObj._seqFlowMask[fsid]) {
                        mask |= (edgeObj._seqFlowMask[fsid] || gMask);
                    }
                }
            }
            return mask || gMask;
        },

        getPhenomenonData: function(type) {
            if (!window.GexfJS || !GexfJS.graph || !GexfJS.graph.nodeList) {
                return { rawEdges: {}, explicitNodes: {}, dashedEdges: {}, loci: [] };
            }
            if (!this._phenomenonDataCache) {
                this._phenomenonDataCache = {};
            }
            if (this._phenomenonDataCache[type]) {
                return this._phenomenonDataCache[type];
            }

            var rawEdges = {};
            var explicitNodes = {};
            var dashedEdges = {};

            var addEdgesByAttr = function(attrName, attrValue, isDashed) {
                var attrId = GexfJS._edge_attr_value && GexfJS._edge_attr_value[attrName];
                if (typeof attrId !== 'undefined' && GexfJS.path_highlights && GexfJS.path_highlights[attrId]) {
                    var edges = GexfJS.path_highlights[attrId][attrValue];
                    if (edges) {
                        for (var edgeId in edges) {
                            rawEdges[edgeId] = true;
                            if (isDashed) dashedEdges[edgeId] = true;
                        }
                    }
                }
            };

            var checkNodeBool = function(nodeObj, attrName) {
                var aId = GexfJS._node_attr_value && GexfJS._node_attr_value[attrName];
                if (typeof aId !== 'undefined' && nodeObj.attributes) {
                    return String(nodeObj.attributes[aId]).toLowerCase() === 'true';
                }
                return false;
            };

            if (type === 'superbubbles') {
                addEdgesByAttr('is_superbubble', 'true', false);
                addEdgesByAttr('alt_path_junction', 'true', false);
                addEdgesByAttr('alternative_path', 'true', false);
                var conflictId = GexfJS._node_attr_value && GexfJS._node_attr_value['conflict'];
                GexfJS.graph.nodeList.forEach(function(node) {
                    var isSpecial = false;
                    if (checkNodeBool(node, 'is_superbubble')) isSpecial = true;
                    if (checkNodeBool(node, 'alternative_path')) isSpecial = true;
                    if (node.attributes && typeof conflictId !== 'undefined' && String(node.attributes[conflictId]) === "4") isSpecial = true;
                    if (isSpecial) explicitNodes[node.id] = true;
                });
            } else if (type === 'tandem_repeats') {
                addEdgesByAttr('repeat_ambiguity_detour', 'true', false);
                addEdgesByAttr('sv_class', 'repeat_ambiguity_detour', false);
                var cnvClass = this.getCnvClassification();
                Object.keys(cnvClass.localNodes).forEach(function(nid) {
                    explicitNodes[nid] = true;
                });
            } else if (type === 'fragmented_paralogs') {
                var cnvClass = this.getCnvClassification();
                Object.keys(cnvClass.fragNodes).forEach(function(nid) {
                    explicitNodes[nid] = true;
                });
                if (Object.keys(explicitNodes).length === 0) {
                    addEdgesByAttr('repeat_fragmentation_junction', 'true', false);
                }
            } else if (type === 'remote_cnv') {
                var cnvClass = this.getCnvClassification();
                Object.keys(cnvClass.remoteNodes).forEach(function(nid) {
                    explicitNodes[nid] = true;
                });
            } else if (type === 'alt_paths') {
                addEdgesByAttr('alt_path_junction', 'true', false);
                addEdgesByAttr('alternative_path', 'true', false);
                var conflictId = GexfJS._node_attr_value && GexfJS._node_attr_value['conflict'];
                GexfJS.graph.nodeList.forEach(function(node) {
                    var isSpecial = false;
                    if (checkNodeBool(node, 'alternative_path')) isSpecial = true;
                    if (node.attributes && typeof conflictId !== 'undefined' && String(node.attributes[conflictId]) === "4") isSpecial = true;
                    if (isSpecial) explicitNodes[node.id] = true;
                });
            } else if (type === 'translocation_bridges') {
                addEdgesByAttr('bridge_junction', 'true', true);
                addEdgesByAttr('translocation_bridge', 'true', false);
                addEdgesByAttr('block', 'Replicon Bridge', false);
                addEdgesByAttr('block_name', 'Replicon Bridge', false);
                addEdgesByAttr('block_id', 'Replicon Bridge', false);
                var blockNodeAttrId = GexfJS._node_attr_value && (GexfJS._node_attr_value['block_name'] || GexfJS._node_attr_value['block_id'] || GexfJS._node_attr_value['block']);
                GexfJS.graph.nodeList.forEach(function(node) {
                    var isBridgeNode = checkNodeBool(node, 'translocation_bridge');
                    if (!isBridgeNode && typeof blockNodeAttrId !== 'undefined' && node.attributes && node.attributes[blockNodeAttrId] != null) {
                        var blkTokens = String(node.attributes[blockNodeAttrId]).split(',').map(function(s) { return s.trim(); });
                        if (blkTokens.indexOf('Replicon Bridge') !== -1) {
                            isBridgeNode = true;
                        }
                    }
                    if (isBridgeNode) {
                        explicitNodes[node.id] = true;
                    }
                });
            } else if (type === 'rearrangements') {
                addEdgesByAttr('breakpoint_junction', 'true', true);
                var conflictId = GexfJS._node_attr_value && GexfJS._node_attr_value['conflict'];
                GexfJS.graph.nodeList.forEach(function(node) {
                    var isSpecial = false;
                    if (checkNodeBool(node, 'synteny_breakpoint')) isSpecial = true;
                    if (node.attributes && typeof conflictId !== 'undefined' && String(node.attributes[conflictId]) === "1") isSpecial = true;
                    if (isSpecial) explicitNodes[node.id] = true;
                });
            } else if (type === 'rearrangement_junctions') {
                addEdgesByAttr('inter_contig_rearrangement', 'true', true);
                addEdgesByAttr('intra_contig_rearrangement', 'true', true);
                // Guard against legacy GEXF files where superbubbles or alt paths were also tagged with intra/inter_contig_rearrangement
                var excludeEdgeAttrs = ['is_superbubble', 'alternative_path', 'alt_path_junction', 'translocation_bridge', 'bridge_junction', 'breakpoint_junction'];
                excludeEdgeAttrs.forEach(function(exAttr) {
                    var exId = GexfJS._edge_attr_value && GexfJS._edge_attr_value[exAttr];
                    if (typeof exId !== 'undefined' && GexfJS.path_highlights && GexfJS.path_highlights[exId] && GexfJS.path_highlights[exId]['true']) {
                        for (var eid in GexfJS.path_highlights[exId]['true']) {
                            delete rawEdges[eid];
                            delete dashedEdges[eid];
                        }
                    }
                });
            } else if (type === 'inversions') {
                addEdgesByAttr('inverted_block', 'true', false);
                GexfJS.graph.nodeList.forEach(function(node) {
                    if (checkNodeBool(node, 'inverted_block')) {
                        explicitNodes[node.id] = true;
                    }
                });
            } else if (type === 'breaks') {
                addEdgesByAttr('is_scaffold_path', 'true', true);
                addEdgesByAttr('sv_class', 'potential_scaffold', true);
                var conflictId = GexfJS._node_attr_value && GexfJS._node_attr_value['conflict'];
                var bridgeId = GexfJS._node_attr_value && GexfJS._node_attr_value['is_scaffold_bridge'];
                GexfJS.graph.nodeList.forEach(function(node) {
                    var isSpecial = false;
                    if (checkNodeBool(node, 'assembly_repeat_break')) isSpecial = true;
                    if (checkNodeBool(node, 'is_scaffold_path')) isSpecial = true;
                    if (node.attributes && typeof bridgeId !== 'undefined' && String(node.attributes[bridgeId]).toLowerCase() === 'true') isSpecial = true;
                    if (node.attributes && typeof conflictId !== 'undefined' && String(node.attributes[conflictId]) === "2") isSpecial = true;
                    if (isSpecial) explicitNodes[node.id] = true;
                });
            }

            var loci = this.buildPhenomenonLoci(type, rawEdges, explicitNodes, dashedEdges);
            var res = {
                rawEdges: rawEdges,
                explicitNodes: explicitNodes,
                dashedEdges: dashedEdges,
                loci: loci
            };
            this._phenomenonDataCache[type] = res;
            return res;
        },

        buildPhenomenonLoci: function(type, rawEdges, explicitNodes, dashedEdges) {
            if (!window.GexfJS || !GexfJS.graph) return [];
            var _self = this;
            var nodeList = GexfJS.graph.nodeList || [];
            var edgeList = GexfJS.graph.edgeList || [];
            var nodeById = {};
            var nodeIdxById = {};
            nodeList.forEach(function(n, idx) {
                nodeById[n.id] = n;
                nodeIdxById[n.id] = idx;
            });

            // Collect all nodes directly touched by either explicitNodes or rawEdges.
            // For CNV phenomena (tandem_repeats, fragmented_paralogs, remote_cnv) where explicitNodes are tagged,
            // only include explicitNodes in involvedNodes so single-copy flanking anchors (e.g. Node 851 on a
            // repeat_ambiguity_detour edge) remain 1-hop Flanking Anchors and never chain separate CNV loci together.
            var involvedNodes = {};
            var isCnvExplicitOnly = (
                (type === 'tandem_repeats' || type === 'fragmented_paralogs' || type === 'remote_cnv') &&
                Object.keys(explicitNodes).length > 0
            );
            Object.keys(explicitNodes).forEach(function(nid) { involvedNodes[nid] = true; });
            if (!isCnvExplicitOnly) {
                Object.keys(rawEdges).forEach(function(eid) {
                    var e = GexfJS.graph.edgeLookup[eid];
                    if (e) {
                        var sn = nodeList[e.source];
                        var tn = nodeList[e.target];
                        if (sn) involvedNodes[sn.id] = true;
                        if (tn) involvedNodes[tn.id] = true;
                    }
                });
            }

            var involvedIds = Object.keys(involvedNodes);
            if (involvedIds.length === 0) return [];

            // Adjacency map across the full graph for 1-hop anchor discovery and degree analysis
            var adjEdgesByNodeId = {};
            edgeList.forEach(function(e) {
                var sn = nodeList[e.source];
                var tn = nodeList[e.target];
                if (!sn || !tn) return;
                if (!adjEdgesByNodeId[sn.id]) adjEdgesByNodeId[sn.id] = [];
                if (!adjEdgesByNodeId[tn.id]) adjEdgesByNodeId[tn.id] = [];
                adjEdgesByNodeId[sn.id].push({ edge: e, neighborId: tn.id });
                adjEdgesByNodeId[tn.id].push({ edge: e, neighborId: sn.id });
            });

            // Union-Find over involvedIds
            var parent = {};
            involvedIds.forEach(function(nid) { parent[nid] = nid; });
            var find = function(x) {
                while (parent[x] !== x) {
                    parent[x] = parent[parent[x]];
                    x = parent[x];
                }
                return x;
            };
            var union = function(a, b) {
                if (!(a in parent) || !(b in parent)) return;
                var ra = find(a), rb = find(b);
                if (ra !== rb) parent[ra] = rb;
            };

            var sbAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['superbubble_id'] : undefined;
            var altEvAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['alt_path_event_id'] : undefined;
            var brEvAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['bridge_event_id'] : undefined;
            var cnvAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['cnv_cluster_id'] : undefined;
            var breakAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['assembly_repeat_break'] : undefined;
            var scafEvAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['scaffold_event_id'] : undefined;
            var edgeScafEvAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['scaffold_event_id'] : undefined;

            if (type !== 'breaks') {
                // 1. Union endpoints of rawEdges
                Object.keys(rawEdges).forEach(function(eid) {
                    var e = GexfJS.graph.edgeLookup[eid];
                    if (e) {
                        var sn = nodeList[e.source];
                        var tn = nodeList[e.target];
                        if (sn && tn) union(sn.id, tn.id);
                    }
                });

                // 2. Union adjacent involved nodes
                edgeList.forEach(function(e) {
                    var sn = nodeList[e.source];
                    var tn = nodeList[e.target];
                    if (sn && tn && involvedNodes[sn.id] && involvedNodes[tn.id]) {
                        union(sn.id, tn.id);
                    }
                });
            }

            // 3. Union by shared superbubble_id, alt_path_event_id, bridge_event_id, or cnv_cluster_id when applicable
            var unionByCsvNodeAttr = function(attrId) {
                if (typeof attrId === 'undefined') return;
                var byTok = {};
                involvedIds.forEach(function(nid) {
                    var n = nodeById[nid];
                    var val = (n && n.attributes && n.attributes[attrId]) ? String(n.attributes[attrId]).trim() : '';
                    if (val && val !== 'None' && val !== '0') {
                        val.split(',').forEach(function(tok) {
                            var t = tok.trim();
                            if (!t) return;
                            if (byTok[t]) union(byTok[t], nid);
                            else byTok[t] = nid;
                        });
                    }
                });
            };
            if (type === 'superbubbles') {
                unionByCsvNodeAttr(sbAttrId);
                unionByCsvNodeAttr(altEvAttrId);
            } else if (type === 'alt_paths') {
                unionByCsvNodeAttr(altEvAttrId);
            } else if (type === 'translocation_bridges') {
                unionByCsvNodeAttr(brEvAttrId);
            } else if (type === 'remote_cnv') {
                // Union all copies sharing a cnv_cluster_id across the graph so each Remote CNV Cluster locus
                // highlights its dispersed paralogous copies together across the genome.
                unionByCsvNodeAttr(cnvAttrId);
            } else if ((type === 'tandem_repeats' || type === 'fragmented_paralogs') && typeof cnvAttrId !== 'undefined') {
                // Only union nodes sharing a cnv_cluster_id if they are locally proximate in the graph (distance <= 4 hops).
                // Distant paralogous operons that share a cnv_cluster_id remain separate spatial loci in Local / Fragmented views.
                var byCnvList = {};
                involvedIds.forEach(function(nid) {
                    var n = nodeById[nid];
                    var val = (n && n.attributes && n.attributes[cnvAttrId]) ? String(n.attributes[cnvAttrId]).trim() : '';
                    if (val && val !== 'None' && val !== '0') {
                        if (!byCnvList[val]) byCnvList[val] = [];
                        byCnvList[val].push(nid);
                    }
                });
                Object.keys(byCnvList).forEach(function(val) {
                    var list = byCnvList[val];
                    var inList = {};
                    list.forEach(function(id) { inList[id] = true; });
                    list.forEach(function(startId) {
                        var q = [{ id: startId, d: 0 }];
                        var seen = {};
                        seen[startId] = true;
                        for (var qi = 0; qi < q.length; qi++) {
                            var item = q[qi];
                            if (item.d >= 4) continue;
                            var inc = adjEdgesByNodeId[item.id] || [];
                            for (var ii = 0; ii < inc.length; ii++) {
                                var nb = inc[ii].neighborId;
                                if (!seen[nb]) {
                                    seen[nb] = true;
                                    if (inList[nb]) union(startId, nb);
                                    q.push({ id: nb, d: item.d + 1 });
                                }
                            }
                        }
                    });
                });
            }

            // Group nodes and edges into connected components
            var compMap = {};
            if (type === 'breaks') {
                // Partition Repeat Breaks & Scaffolds by discrete scaffold_event_id (1-to-1 with *_scaffold_recommendations.tsv)
                // so overlapping scaffold events for different draft genomes are not merged into a single ambiguous locus.
                var nodeHasScafEv = {};
                var scafCompNodeSets = {};
                var addScafNode = function(evTok, nid) {
                    var k = 'scaf_' + evTok;
                    if (!compMap[k]) {
                        compMap[k] = { nodeIds: [], edgeIds: {}, scaffoldEventId: evTok };
                        scafCompNodeSets[k] = {};
                    }
                    if (!scafCompNodeSets[k][nid]) {
                        scafCompNodeSets[k][nid] = true;
                        compMap[k].nodeIds.push(nid);
                    }
                    nodeHasScafEv[nid] = true;
                };
                if (typeof scafEvAttrId !== 'undefined') {
                    involvedIds.forEach(function(nid) {
                        var n = nodeById[nid];
                        var val = (n && n.attributes && n.attributes[scafEvAttrId] != null) ? String(n.attributes[scafEvAttrId]).trim() : '';
                        if (val && val !== 'None' && val !== '0') {
                            val.split(',').forEach(function(tok) {
                                var t = tok.trim();
                                if (t && t !== 'None' && t !== '0') addScafNode(t, nid);
                            });
                        }
                    });
                }
                Object.keys(rawEdges).forEach(function(eid) {
                    var e = GexfJS.graph.edgeLookup[eid];
                    if (!e) return;
                    var sn = nodeList[e.source];
                    var tn = nodeList[e.target];
                    var evVal = (typeof edgeScafEvAttrId !== 'undefined' && e.attributes && e.attributes[edgeScafEvAttrId] != null)
                        ? String(e.attributes[edgeScafEvAttrId]).trim()
                        : '';
                    if (evVal && evVal !== 'None' && evVal !== '0') {
                        evVal.split(',').forEach(function(tok) {
                            var t = tok.trim();
                            if (!t || t === 'None' || t === '0') return;
                            var k = 'scaf_' + t;
                            if (sn) addScafNode(t, sn.id);
                            if (tn) addScafNode(t, tn.id);
                            if (compMap[k]) compMap[k].edgeIds[eid] = true;
                        });
                    }
                });
                // Any standalone assembly_repeat_break nodes not covered by a scaffold_event_id form separate break loci
                var ungroupedBreakIds = involvedIds.filter(function(nid) { return !nodeHasScafEv[nid]; });
                if (ungroupedBreakIds.length > 0) {
                    var ugSet = {};
                    ungroupedBreakIds.forEach(function(nid) { ugSet[nid] = true; });
                    edgeList.forEach(function(e) {
                        var sn = nodeList[e.source];
                        var tn = nodeList[e.target];
                        if (sn && tn && ugSet[sn.id] && ugSet[tn.id]) {
                            union(sn.id, tn.id);
                        }
                    });
                    ungroupedBreakIds.forEach(function(nid) {
                        var r = 'brk_' + find(nid);
                        if (!compMap[r]) compMap[r] = { nodeIds: [], edgeIds: {} };
                        compMap[r].nodeIds.push(nid);
                    });
                }
            } else {
                involvedIds.forEach(function(nid) {
                    var r = find(nid);
                    if (!compMap[r]) compMap[r] = { nodeIds: [], edgeIds: {} };
                    compMap[r].nodeIds.push(nid);
                });

                Object.keys(rawEdges).forEach(function(eid) {
                    var e = GexfJS.graph.edgeLookup[eid];
                    if (!e) return;
                    var sn = nodeList[e.source];
                    var tn = nodeList[e.target];
                    if (sn && (sn.id in parent)) {
                        var rs = find(sn.id);
                        if (compMap[rs]) compMap[rs].edgeIds[eid] = true;
                    }
                    if (tn && (tn.id in parent)) {
                        var rt = find(tn.id);
                        if (compMap[rt]) compMap[rt].edgeIds[eid] = true;
                    }
                });
            }

            var loci = [];
            Object.keys(compMap).forEach(function(rootId) {
                var c = compMap[rootId];

                // Distinguish Focal Variant Nodes from Boundary Conserved Anchor Nodes
                var focalIds = [];
                var boundaryAnchorSet = {};
                var scaffoldEndpointIds = [];
                var scaffoldGapIds = [];

                if (type === 'breaks' && c.scaffoldEventId) {
                    // Identify Contig Break Endpoints (C1, C2: degree-1 endpoints of the scaffold path) vs. Bridged Gap Nodes (interior degree >= 2)
                    var scafDeg = {};
                    c.nodeIds.forEach(function(nid) { scafDeg[nid] = 0; });
                    Object.keys(c.edgeIds).forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (!e) return;
                        var sn = nodeList[e.source];
                        var tn = nodeList[e.target];
                        if (sn && (sn.id in scafDeg)) scafDeg[sn.id]++;
                        if (tn && (tn.id in scafDeg)) scafDeg[tn.id]++;
                    });
                    if (c.nodeIds.length <= 2) {
                        scaffoldEndpointIds = c.nodeIds.slice();
                    } else {
                        c.nodeIds.forEach(function(nid) {
                            if (scafDeg[nid] === 1) scaffoldEndpointIds.push(nid);
                            else scaffoldGapIds.push(nid);
                        });
                        if (scaffoldEndpointIds.length === 0) {
                            scaffoldEndpointIds = [c.nodeIds[0], c.nodeIds[c.nodeIds.length - 1]];
                        }
                    }
                    scaffoldEndpointIds.sort(function(a, b) {
                        var na = parseInt(a, 10), nb = parseInt(b, 10);
                        if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
                        return String(a).localeCompare(String(b));
                    });
                    focalIds = scaffoldEndpointIds.concat(scaffoldGapIds);
                } else if (type === 'superbubbles') {
                    var hasExplicitSb = c.nodeIds.some(function(nid) { return Boolean(explicitNodes[nid]); });
                    var allExplicitSb = c.nodeIds.every(function(nid) { return Boolean(explicitNodes[nid]); });
                    if (hasExplicitSb && !allExplicitSb) {
                        // Interior variant nodes have is_superbubble=true; entry/exit pinch-point anchors are untagged endpoints of rawEdges
                        c.nodeIds.forEach(function(nid) {
                            if (explicitNodes[nid]) focalIds.push(nid);
                            else boundaryAnchorSet[nid] = true;
                        });
                    } else {
                        // Fallback for legacy GEXF files where entry/exit anchors also had is_superbubble=true
                        var interior = [];
                        var boundary = [];
                        c.nodeIds.forEach(function(nid) {
                            var inc = adjEdgesByNodeId[nid] || [];
                            var touchesExterior = inc.some(function(item) { return !rawEdges[item.edge.id]; });
                            if (touchesExterior) boundary.push(nid);
                            else interior.push(nid);
                        });
                        if (interior.length > 0) {
                            focalIds = interior;
                            boundary.forEach(function(bid) { boundaryAnchorSet[bid] = true; });
                        } else {
                            focalIds = c.nodeIds.slice();
                        }
                    }
                } else {
                    var hasExplicitInComp = c.nodeIds.some(function(nid) { return Boolean(explicitNodes[nid]); });
                    if (hasExplicitInComp && (type === 'alt_paths' || type === 'translocation_bridges' || type === 'rearrangements' || type === 'fragmented_paralogs' || type === 'tandem_repeats' || type === 'remote_cnv' || type === 'inversions' || type === 'breaks')) {
                        c.nodeIds.forEach(function(nid) {
                            if (explicitNodes[nid]) focalIds.push(nid);
                            else boundaryAnchorSet[nid] = true;
                        });
                    } else {
                        focalIds = c.nodeIds.slice();
                    }
                }

                var focalSet = {};
                focalIds.forEach(function(nid) { focalSet[nid] = true; });

                // Discover 1-hop flanking conserved anchor nodes connected to focal nodes
                // (For scaffold events in 'breaks', only expand outward from the contig break endpoints C1/C2 so multi-replicon repeat nodes inside a bridged gap do not pull in other chromosomes)
                var transNodeAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['translocation_bridge'] : undefined;
                var isRepliconHubLocus = (type === 'translocation_bridges') && !focalIds.some(function(fid) {
                    var fn = nodeById[fid];
                    return Boolean(fn && fn.attributes && typeof transNodeAttrId !== 'undefined' && String(fn.attributes[transNodeAttrId]).toLowerCase() === 'true');
                });
                var anchorSeedIds = (type === 'breaks' && scaffoldEndpointIds.length > 0) ? scaffoldEndpointIds : focalIds;
                anchorSeedIds.forEach(function(nid) {
                    var inc = adjEdgesByNodeId[nid] || [];
                    var hasFocalNeighbor = inc.some(function(item) { return Boolean(focalSet[item.neighborId]); });
                    inc.forEach(function(item) {
                        if (!focalSet[item.neighborId]) {
                            boundaryAnchorSet[item.neighborId] = true;
                        }
                        if (type === 'breaks' && c.scaffoldEventId) {
                            // Add approaching/departing edges incident to the C1/C2 break endpoints so the arriving broken contigs are visible
                            c.edgeIds[item.edge.id] = true;
                        } else if (isRepliconHubLocus) {
                            // Multi-node Replicon Bridge hubs (block == 'Replicon Bridge') lack explicit bridge_junction edges;
                            // include all 1-hop cross-block attachment edges to flanking Block_* anchors so every bridged replicon is visibly connected
                            c.edgeIds[item.edge.id] = true;
                            if (!focalSet[item.neighborId] && dashedEdges) {
                                dashedEdges[item.edge.id] = true;
                            }
                        } else if ((type !== 'rearrangement_junctions' && (focalSet[item.neighborId] || !hasFocalNeighbor)) || Object.keys(c.edgeIds).length === 0) {
                            c.edgeIds[item.edge.id] = true;
                        }
                    });
                });

                var anchorIds = Object.keys(boundaryAnchorSet);
                var activeEdgeIds = Object.keys(c.edgeIds);

                // Discover Reference / Conserved Backbone Edges connecting the flanking anchors (or anchors to focal nodes along non-active edges)
                var referenceEdgeSet = {};
                anchorIds.forEach(function(aid) {
                    var inc = adjEdgesByNodeId[aid] || [];
                    inc.forEach(function(item) {
                        var eid = item.edge.id;
                        if (c.edgeIds[eid]) return;
                        if (boundaryAnchorSet[item.neighborId] || focalSet[item.neighborId]) {
                            referenceEdgeSet[eid] = true;
                        }
                    });
                });

                // Compute per-genome & per-contig copy counts (max per family/CNV cluster) and classify Event Carriers vs. Reference/Backbone
                var genomeCopies = {};
                var clusterCopiesByGenome = {};
                var genomeFocalContigs = {};
                var contigToGenome = {};
                focalIds.forEach(function(nid) {
                    var n = nodeById[nid];
                    if (n && n.featureMap) {
                        var cnvClusterKey = (typeof cnvAttrId !== 'undefined' && n.attributes && n.attributes[cnvAttrId] != null && String(n.attributes[cnvAttrId]) !== '' && String(n.attributes[cnvAttrId]) !== '0')
                            ? ('cnv_' + String(n.attributes[cnvAttrId]))
                            : ('node_' + nid);
                        for (var gid in n.featureMap) {
                            if (gid === 'info') continue;
                            var cMap = n.featureMap[gid];
                            if (cMap && typeof cMap === 'object') {
                                if (!genomeFocalContigs[gid]) genomeFocalContigs[gid] = {};
                                if (!clusterCopiesByGenome[gid]) clusterCopiesByGenome[gid] = {};
                                var nodeCopySum = 0;
                                for (var sid in cMap) {
                                    genomeFocalContigs[gid][sid] = true;
                                    contigToGenome[sid] = gid;
                                    var fArr = cMap[sid];
                                    var cnt = Array.isArray(fArr) ? fArr.length : 1;
                                    nodeCopySum += cnt;
                                }
                                clusterCopiesByGenome[gid][cnvClusterKey] = (clusterCopiesByGenome[gid][cnvClusterKey] || 0) + nodeCopySum;
                                if (clusterCopiesByGenome[gid][cnvClusterKey] > (genomeCopies[gid] || 0)) {
                                    genomeCopies[gid] = clusterCopiesByGenome[gid][cnvClusterKey];
                                }
                            }
                        }
                    }
                });
                anchorIds.forEach(function(aid) {
                    var n = nodeById[aid];
                    if (n && n.featureMap) {
                        for (var gid in n.featureMap) {
                            if (gid === 'info') continue;
                            var cMap = n.featureMap[gid];
                            if (cMap && typeof cMap === 'object') {
                                for (var sid in cMap) {
                                    contigToGenome[sid] = gid;
                                }
                            }
                        }
                    }
                });

                var eventGenomesSet = {};
                var eventContigsSet = {};
                var refGenomesSet = {};
                var refContigsSet = {};
                var eventRoleTitle = 'Variant / Event Carriers';
                var refRoleTitle = 'Flanking / Backbone Reference';

                // Collect all anchor genomes/contigs first
                var allAnchorGenomes = {};
                var allAnchorContigs = {};
                anchorIds.forEach(function(aid) {
                    var n = nodeById[aid];
                    if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { allAnchorGenomes[g] = true; });
                    if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { allAnchorContigs[s] = true; });
                });

                if (type === 'tandem_repeats' || type === 'fragmented_paralogs' || type === 'remote_cnv') {
                    eventRoleTitle = (type === 'fragmented_paralogs')
                        ? 'Fragmented / Multi-Contig Carriers'
                        : (type === 'remote_cnv' ? 'Multi-Locus CNV Carriers' : 'Multi-Copy CNV Carriers');
                    refRoleTitle = (type === 'fragmented_paralogs')
                        ? 'Contiguous Reference Carriers'
                        : 'Single-Copy / Collinear Reference';
                    // Check cluster-wide contigs/copies across all involved nodes sharing this locus's cnv_cluster_id(s)
                    var locusCnvIds = {};
                    if (typeof cnvAttrId !== 'undefined') {
                        focalIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            var val = (n && n.attributes && n.attributes[cnvAttrId]) ? String(n.attributes[cnvAttrId]).trim() : '';
                            if (val && val !== 'None' && val !== '0') locusCnvIds[val] = true;
                        });
                    }
                    var clusterGlobalContigs = {};
                    var clusterGlobalCopies = {};
                    if (Object.keys(locusCnvIds).length > 0) {
                        involvedIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            if (!n || !n.featureMap) return;
                            var val = (n.attributes && n.attributes[cnvAttrId]) ? String(n.attributes[cnvAttrId]).trim() : '';
                            if (!locusCnvIds[val]) return;
                            for (var gid in n.featureMap) {
                                if (gid === 'info') continue;
                                var cMap = n.featureMap[gid];
                                if (cMap && typeof cMap === 'object') {
                                    if (!clusterGlobalContigs[gid]) clusterGlobalContigs[gid] = {};
                                    if (!clusterGlobalCopies[gid]) clusterGlobalCopies[gid] = {};
                                    for (var sid in cMap) {
                                        clusterGlobalContigs[gid][sid] = true;
                                        var fArr = cMap[sid];
                                        var cnt = Array.isArray(fArr) ? fArr.length : 1;
                                        clusterGlobalCopies[gid][val] = (clusterGlobalCopies[gid][val] || 0) + cnt;
                                    }
                                }
                            }
                        });
                    }
                    Object.keys(genomeCopies).forEach(function(gid) {
                        var cSet = genomeFocalContigs[gid] || {};
                        var numContigs = Object.keys(cSet).length;
                        var globalNumContigs = clusterGlobalContigs[gid] ? Object.keys(clusterGlobalContigs[gid]).length : numContigs;
                        var maxGlobalCopies = genomeCopies[gid] || 0;
                        if (clusterGlobalCopies[gid]) {
                            for (var cv in clusterGlobalCopies[gid]) {
                                if (clusterGlobalCopies[gid][cv] > maxGlobalCopies) maxGlobalCopies = clusterGlobalCopies[gid][cv];
                            }
                        }
                        var isEvent = (type === 'fragmented_paralogs')
                            ? (numContigs > 1)
                            : (type === 'remote_cnv'
                                ? (maxGlobalCopies > 1 || globalNumContigs > 1)
                                : (genomeCopies[gid] > 1 || maxGlobalCopies > 1));
                        if (isEvent) {
                            eventGenomesSet[gid] = true;
                            Object.keys(cSet).forEach(function(s) { eventContigsSet[s] = true; });
                        } else {
                            refGenomesSet[gid] = true;
                            Object.keys(cSet).forEach(function(s) { refContigsSet[s] = true; });
                        }
                    });
                    // If all genomes had 1 copy per node (e.g., 2 separate paralog nodes), fallback to showing all focal as event
                    if (Object.keys(eventGenomesSet).length === 0) {
                        Object.keys(genomeCopies).forEach(function(gid) {
                            eventGenomesSet[gid] = true;
                            Object.keys(genomeFocalContigs[gid] || {}).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                        refGenomesSet = {};
                        refContigsSet = {};
                    }
                    // For Fragmented Localized Repeats, highlight edges carried by fragmented event contigs as active (purple)
                    // and edges carried exclusively by contiguous reference contigs (bridging the contig break) as reference (green dashed)
                    if (type === 'fragmented_paralogs' && Object.keys(eventContigsSet).length > 0 && Object.keys(refContigsSet).length > 0) {
                        var newActiveEdgeSet = {};
                        var newRefEdgeSet = {};
                        var checkLocusEdge = function(eid) {
                            var eObj = GexfJS.graph.edgeLookup[eid];
                            if (!eObj || !eObj.sequences) return;
                            var hasEvSeq = false, hasRefSeq = false;
                            for (var seqId in eObj.sequences) {
                                if (eventContigsSet[seqId]) hasEvSeq = true;
                                if (refContigsSet[seqId]) hasRefSeq = true;
                            }
                            if (hasEvSeq) {
                                newActiveEdgeSet[eid] = true;
                            } else if (hasRefSeq) {
                                newRefEdgeSet[eid] = true;
                            }
                        };
                        focalIds.forEach(function(nid) {
                            (adjEdgesByNodeId[nid] || []).forEach(function(item) {
                                if (focalSet[item.neighborId] || boundaryAnchorSet[item.neighborId]) {
                                    checkLocusEdge(item.edge.id);
                                }
                            });
                        });
                        if (Object.keys(newActiveEdgeSet).length > 0) {
                            c.edgeIds = newActiveEdgeSet;
                            activeEdgeIds = Object.keys(newActiveEdgeSet);
                            Object.keys(newRefEdgeSet).forEach(function(reid) { referenceEdgeSet[reid] = true; });
                            Object.keys(newActiveEdgeSet).forEach(function(aeid) { delete referenceEdgeSet[aeid]; });
                        }
                    }
                } else if (type === 'breaks') {
                    eventRoleTitle = 'Fragmented / Repeat-Broken Contigs';
                    refRoleTitle = 'Bridging Scaffold Reference';
                    var scafEntAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['scaffold_entities'] : undefined;
                    var scafPathEdges = [];
                    var bridgeContigEdgeCount = {};
                    var bridgeGenomes = {};
                    var commonTargetGenomes = null;
                    var unionTargetGenomes = {};

                    Object.keys(rawEdges).forEach(function(eid) {
                        if (!c.edgeIds[eid]) return;
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (!e) return;
                        // If this is a specific scaffold_event_id locus, only count rawEdges that belong to this scaffold_event_id
                        if (c.scaffoldEventId && typeof edgeScafEvAttrId !== 'undefined' && e.attributes && e.attributes[edgeScafEvAttrId] != null) {
                            var eEvs = String(e.attributes[edgeScafEvAttrId]).split(',').map(function(x) { return x.trim(); });
                            if (eEvs.indexOf(String(c.scaffoldEventId)) === -1) return;
                        }
                        scafPathEdges.push(eid);
                        if (e.genomes) Object.keys(e.genomes).forEach(function(g) { bridgeGenomes[g] = true; });
                        if (e.sequences) {
                            Object.keys(e.sequences).forEach(function(s) {
                                bridgeContigEdgeCount[s] = (bridgeContigEdgeCount[s] || 0) + 1;
                            });
                        }
                        var edgeTargets = {};
                        if (typeof scafEntAttrId !== 'undefined' && e.attributes && e.attributes[scafEntAttrId]) {
                            String(e.attributes[scafEntAttrId]).split(',').forEach(function(tok) {
                                var g = tok.trim();
                                if (g && g !== 'None') {
                                    edgeTargets[g] = true;
                                    unionTargetGenomes[g] = true;
                                }
                            });
                        }
                        if (Object.keys(edgeTargets).length > 0) {
                            if (commonTargetGenomes === null) {
                                commonTargetGenomes = edgeTargets;
                            } else {
                                var nextCommon = {};
                                Object.keys(commonTargetGenomes).forEach(function(g) {
                                    if (edgeTargets[g]) nextCommon[g] = true;
                                });
                                commonTargetGenomes = nextCommon;
                            }
                        }
                    });

                    var epList = (scaffoldEndpointIds && scaffoldEndpointIds.length > 0) ? scaffoldEndpointIds : focalIds;
                    var epContigsByGenome = {};
                    epList.forEach(function(nid) {
                        var n = nodeById[nid];
                        if (!n || !n.sequences) return;
                        Object.keys(n.sequences).forEach(function(s) {
                            var g = contigToGenome[s];
                            if (g) {
                                if (!epContigsByGenome[g]) epContigsByGenome[g] = {};
                                epContigsByGenome[g][s] = true;
                            }
                        });
                    });

                    var candidateTargets = (commonTargetGenomes && Object.keys(commonTargetGenomes).length > 0)
                        ? Object.keys(commonTargetGenomes)
                        : Object.keys(unionTargetGenomes);

                    // Filter candidate scaffold targets to genomes that actually have broken contigs at the C1/C2 endpoints
                    var verifiedTargets = candidateTargets.filter(function(g) {
                        var epContigs = epContigsByGenome[g] ? Object.keys(epContigsByGenome[g]) : [];
                        var presentOnAllEndpoints = epList.every(function(nid) {
                            var n = nodeById[nid];
                            return Boolean(n && n.genomes && n.genomes[g]);
                        });
                        if (epList.length >= 2) {
                            return presentOnAllEndpoints && epContigs.length >= 2;
                        }
                        return presentOnAllEndpoints && epContigs.length >= 1;
                    });
                    if (verifiedTargets.length === 0) verifiedTargets = candidateTargets;

                    verifiedTargets.forEach(function(g) {
                        eventGenomesSet[g] = true;
                        var epContigs = epContigsByGenome[g] ? Object.keys(epContigsByGenome[g]) : [];
                        epContigs.forEach(function(cs) { eventContigsSet[cs] = true; });
                    });

                    // For standalone repeat breaks without a scaffold_event_id, check assembly_repeat_break nodes
                    if (Object.keys(eventGenomesSet).length === 0) {
                        focalIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            if (!n || !n.sequences) return;
                            var isBreakNode = (typeof breakAttrId !== 'undefined' && n.attributes && String(n.attributes[breakAttrId]).toLowerCase() === 'true');
                            Object.keys(n.sequences).forEach(function(s) {
                                var g = contigToGenome[s];
                                if (!bridgeContigEdgeCount[s] && isBreakNode) {
                                    if (g) eventGenomesSet[g] = true;
                                    eventContigsSet[s] = true;
                                }
                            });
                        });
                    }
                    if (Object.keys(eventContigsSet).length === 0) {
                        epList.forEach(function(nid) {
                            var n = nodeById[nid];
                            if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                            if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                        });
                    }

                    // Populate Bridging Scaffold Reference with genomes & contigs that traverse the scaffold bridge edges (excluding target broken genomes/contigs)
                    var minBridgeEdges = scafPathEdges.length > 0 ? scafPathEdges.length : 1;
                    Object.keys(bridgeContigEdgeCount).forEach(function(s) {
                        var g = contigToGenome[s];
                        if (eventContigsSet[s] || (g && eventGenomesSet[g])) return;
                        if (bridgeContigEdgeCount[s] >= minBridgeEdges) {
                            refContigsSet[s] = true;
                            if (g) refGenomesSet[g] = true;
                        }
                    });
                    // Fallback if no single reference contig spanned every edge of the bridge
                    if (Object.keys(refContigsSet).length === 0) {
                        Object.keys(bridgeContigEdgeCount).forEach(function(s) {
                            var g = contigToGenome[s];
                            if (!eventContigsSet[s] && (!g || !eventGenomesSet[g])) {
                                refContigsSet[s] = true;
                                if (g) refGenomesSet[g] = true;
                            }
                        });
                    }
                    Object.keys(bridgeGenomes).forEach(function(g) {
                        if (!eventGenomesSet[g]) refGenomesSet[g] = true;
                    });
                } else if (type === 'inversions') {
                    // Recover relative orientation split across undirected inverted_block edges using polarity-normalized sequential feature positions
                    eventRoleTitle = 'Inverted / Minority Orientation (-)';
                    refRoleTitle = 'Majority / Consensus Orientation (+)';

                    var contigPol = _self.getContigPolarities();
                    var getFeatPosAndPeg = function(nodeObj, gid, sid) {
                        if (!nodeObj || !nodeObj.featureMap) return null;
                        var peg = null;
                        if (nodeObj.featureMap[gid] && nodeObj.featureMap[gid][sid] && nodeObj.featureMap[gid][sid][0]) {
                            var fid = String(nodeObj.featureMap[gid][sid][0]);
                            var m = fid.match(/(\d+)$/);
                            if (m) peg = parseInt(m[1], 10);
                        }
                        var pos = peg;
                        if (nodeObj.featureMap.info && nodeObj.featureMap.info[gid] && nodeObj.featureMap.info[gid][sid] &&
                            nodeObj.featureMap.info[gid][sid][0] && typeof nodeObj.featureMap.info[gid][sid][0].start !== 'undefined') {
                            var st = parseInt(nodeObj.featureMap.info[gid][sid][0].start, 10);
                            if (!isNaN(st)) pos = st;
                        }
                        return pos !== null ? { pos: pos, peg: peg } : null;
                    };

                    var allInvGenomes = Object.keys(genomeFocalContigs);
                    var focalContigToGenome = {};
                    allInvGenomes.forEach(function(g) {
                        Object.keys(genomeFocalContigs[g] || {}).forEach(function(s) {
                            focalContigToGenome[s] = g;
                        });
                    });

                    var contigPairSigns = {};
                    var contigSteps = {};
                    var contigNetNorm = {};

                    // 1. Compare polarity-normalized coordinate step direction across every internal edge of the inverted block
                    activeEdgeIds.forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (!e) return;
                        var uNode = GexfJS.graph.nodeList[e.source];
                        var vNode = GexfJS.graph.nodeList[e.target];
                        if (!uNode || !vNode || !uNode.featureMap || !vNode.featureMap) return;

                        var edgeContigDirs = {};
                        allInvGenomes.forEach(function(g) {
                            var uContigs = uNode.featureMap[g];
                            var vContigs = vNode.featureMap[g];
                            if (!uContigs || !vContigs) return;
                            for (var sid in uContigs) {
                                if (vContigs[sid]) {
                                    var uEntry = getFeatPosAndPeg(uNode, g, sid);
                                    var vEntry = getFeatPosAndPeg(vNode, g, sid);
                                    if (uEntry && vEntry && uEntry.pos !== vEntry.pos) {
                                        if (uEntry.peg !== null && vEntry.peg !== null && Math.abs(vEntry.peg - uEntry.peg) > 15) continue;
                                        var rawDir = (vEntry.pos > uEntry.pos) ? 1 : -1;
                                        var normDir = rawDir * (contigPol[sid] || 1);
                                        edgeContigDirs[sid] = normDir;
                                        contigSteps[sid] = (contigSteps[sid] || 0) + 1;
                                        contigNetNorm[sid] = (contigNetNorm[sid] || 0) + normDir;
                                        focalContigToGenome[sid] = g;
                                        if (!contigPairSigns[sid]) contigPairSigns[sid] = {};
                                    }
                                }
                            }
                        });

                        var dirContigs = Object.keys(edgeContigDirs);
                        for (var i = 0; i < dirContigs.length; i++) {
                            var c1 = dirContigs[i];
                            for (var j = i + 1; j < dirContigs.length; j++) {
                                var c2 = dirContigs[j];
                                var prod = edgeContigDirs[c1] * edgeContigDirs[c2];
                                contigPairSigns[c1][c2] = (contigPairSigns[c1][c2] || 0) + prod;
                                contigPairSigns[c2][c1] = (contigPairSigns[c2][c1] || 0) + prod;
                            }
                        }
                    });

                    // 2. Reinforce with boundary edges connecting flanking anchors to opposite ends of the inverted block
                    anchorIds.forEach(function(aid) {
                        var inc = adjEdgesByNodeId[aid] || [];
                        var boundaryContigGroups = [];
                        inc.forEach(function(item) {
                            if (focalSet[item.neighborId] && item.edge) {
                                var bContigs = [];
                                if (item.edge.sequences && Object.keys(item.edge.sequences).length > 0) {
                                    Object.keys(item.edge.sequences).forEach(function(s) {
                                        if (focalContigToGenome[s]) bContigs.push(s);
                                    });
                                } else if (item.edge.genomes) {
                                    Object.keys(item.edge.genomes).forEach(function(g) {
                                        Object.keys(genomeFocalContigs[g] || {}).forEach(function(s) {
                                            bContigs.push(s);
                                        });
                                    });
                                }
                                if (bContigs.length > 0) {
                                    bContigs.forEach(function(s) {
                                        if (!contigPairSigns[s]) contigPairSigns[s] = {};
                                        if (!contigSteps[s]) contigSteps[s] = 1;
                                    });
                                    boundaryContigGroups.push(bContigs);
                                }
                            }
                        });
                        if (boundaryContigGroups.length > 1) {
                            for (var b1 = 0; b1 < boundaryContigGroups.length; b1++) {
                                var cs1 = boundaryContigGroups[b1];
                                for (var p = 0; p < cs1.length; p++) {
                                    for (var q = p + 1; q < cs1.length; q++) {
                                        var s1 = cs1[p], s2 = cs1[q];
                                        contigPairSigns[s1][s2] = (contigPairSigns[s1][s2] || 0) + 2;
                                        contigPairSigns[s2][s1] = (contigPairSigns[s2][s1] || 0) + 2;
                                    }
                                }
                                for (var b2 = b1 + 1; b2 < boundaryContigGroups.length; b2++) {
                                    var cs2 = boundaryContigGroups[b2];
                                    cs1.forEach(function(sa) {
                                        cs2.forEach(function(sb) {
                                            if (sa !== sb) {
                                                contigPairSigns[sa][sb] = (contigPairSigns[sa][sb] || 0) - 2;
                                                contigPairSigns[sb][sa] = (contigPairSigns[sb][sa] || 0) - 2;
                                            }
                                        });
                                    });
                                }
                            }
                        }
                    });

                    // 3. Partition active locus contigs into two orientation groups (grpA vs grpB)
                    var activeInvContigs = Object.keys(contigSteps);
                    if (activeInvContigs.length > 0) {
                        var seedC = activeInvContigs[0];
                        var bestScore = -1;
                        var bestSteps = -1;
                        activeInvContigs.forEach(function(c) {
                            var sScore = 0;
                            for (var other in contigPairSigns[c]) {
                                sScore += Math.abs(contigPairSigns[c][other]);
                            }
                            var st = contigSteps[c] || 0;
                            if (sScore > bestScore || (sScore === bestScore && st > bestSteps)) {
                                bestScore = sScore;
                                bestSteps = st;
                                seedC = c;
                            }
                        });

                        var grpA = [seedC];
                        var grpB = [];
                        activeInvContigs.forEach(function(c) {
                            if (c === seedC) return;
                            var rel = (contigPairSigns[seedC] && typeof contigPairSigns[seedC][c] === 'number') ? contigPairSigns[seedC][c] : 0;
                            if (rel < 0) {
                                grpB.push(c);
                            } else {
                                grpA.push(c);
                            }
                        });

                        if (grpB.length > 0) {
                            var minMainSteps = Math.max(1, Math.floor(focalIds.length * 0.05));
                            var getMainGenomes = function(cArr) {
                                var gSet = {};
                                cArr.forEach(function(c) {
                                    if ((contigSteps[c] || 0) >= minMainSteps && focalContigToGenome[c]) {
                                        gSet[focalContigToGenome[c]] = true;
                                    }
                                });
                                if (Object.keys(gSet).length === 0) {
                                    cArr.forEach(function(c) {
                                        if (focalContigToGenome[c]) gSet[focalContigToGenome[c]] = true;
                                    });
                                }
                                return gSet;
                            };

                            var gASet = getMainGenomes(grpA);
                            var gBSet = getMainGenomes(grpB);
                            var gACount = Object.keys(gASet).length;
                            var gBCount = Object.keys(gBSet).length;
                            var stepsA = 0, stepsB = 0, netNormA = 0, netNormB = 0;
                            grpA.forEach(function(c) { stepsA += (contigSteps[c] || 0); netNormA += (contigNetNorm[c] || 0); });
                            grpB.forEach(function(c) { stepsB += (contigSteps[c] || 0); netNormB += (contigNetNorm[c] || 0); });

                            var invContigs = grpB;
                            var refContigs = grpA;
                            if (gACount < gBCount || (gACount === gBCount && (stepsA < stepsB || (stepsA === stepsB && netNormA < netNormB)))) {
                                invContigs = grpA;
                                refContigs = grpB;
                            }
                            if (gACount === gBCount) {
                                eventRoleTitle = 'Orientation B (Inverted vs. A)';
                                refRoleTitle = 'Orientation A (Reference)';
                            }

                            var invMainGenomes = getMainGenomes(invContigs);
                            var refMainGenomes = getMainGenomes(refContigs);

                            invContigs.forEach(function(s) {
                                var g = focalContigToGenome[s];
                                if ((contigSteps[s] || 0) < minMainSteps && g && refMainGenomes[g] && !invMainGenomes[g]) return;
                                eventContigsSet[s] = true;
                                if (g) eventGenomesSet[g] = true;
                            });
                            refContigs.forEach(function(s) {
                                var g = focalContigToGenome[s];
                                if ((contigSteps[s] || 0) < minMainSteps && g && invMainGenomes[g] && !refMainGenomes[g]) return;
                                refContigsSet[s] = true;
                                if (g) refGenomesSet[g] = true;
                            });

                            // Highlight boundary crossover edges carried strictly by the inverted orientation as dashed active edges
                            Object.keys(referenceEdgeSet).forEach(function(reid) {
                                var reObj = GexfJS.graph.edgeLookup[reid];
                                if (!reObj || !reObj.genomes) return;
                                var reGens = Object.keys(reObj.genomes);
                                var hasInv = false, hasRef = false;
                                reGens.forEach(function(rg) {
                                    if (eventGenomesSet[rg]) hasInv = true;
                                    if (refGenomesSet[rg]) hasRef = true;
                                });
                                if (hasInv && !hasRef) {
                                    delete referenceEdgeSet[reid];
                                    if (activeEdgeIds.indexOf(reid) === -1) activeEdgeIds.push(reid);
                                    if (GexfJS.params.allPhenomDashedEdges) GexfJS.params.allPhenomDashedEdges[reid] = true;
                                    if (dashedEdges) dashedEdges[reid] = true;
                                }
                            });
                        } else {
                            // Fallback if only one orientation is present on the internal edge (e.g., single-strain edge): contrast against flanking anchors
                            allInvGenomes.forEach(function(g) {
                                eventGenomesSet[g] = true;
                                Object.keys(genomeFocalContigs[g] || {}).forEach(function(s) { eventContigsSet[s] = true; });
                            });
                        }
                    }
                } else if (type === 'rearrangement_junctions') {
                    eventRoleTitle = 'Rearrangement Junction Carriers';
                    refRoleTitle = 'Collinear Reference Flanking Blocks';
                    activeEdgeIds.forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                        if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                    });
                    focalIds.forEach(function(nid) {
                        var n = nodeById[nid];
                        if (n && n.genomes) {
                            Object.keys(n.genomes).forEach(function(g) {
                                if (!eventGenomesSet[g]) refGenomesSet[g] = true;
                            });
                        }
                        if (n && n.sequences) {
                            Object.keys(n.sequences).forEach(function(s) {
                                if (!eventContigsSet[s]) refContigsSet[s] = true;
                            });
                        }
                    });
                } else if (type === 'rearrangements') {
                    eventRoleTitle = 'Anchor Collision / Breakpoint Carriers';
                    refRoleTitle = 'Single-Locus Reference Flanking Blocks';
                    var bpJuncGenomes = {};
                    var bpJuncContigs = {};
                    activeEdgeIds.forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { bpJuncGenomes[g] = true; });
                        if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { bpJuncContigs[s] = true; });
                    });
                    var locusContigsByG = {};
                    focalIds.concat(anchorIds).forEach(function(nid) {
                        var n = nodeById[nid];
                        if (!n || !n.sequences) return;
                        Object.keys(n.sequences).forEach(function(s) {
                            var g = contigToGenome[s];
                            if (g) {
                                if (!locusContigsByG[g]) locusContigsByG[g] = {};
                                locusContigsByG[g][s] = true;
                            }
                        });
                    });
                    var multiOrJuncG = {};
                    var singleRefG = {};
                    Object.keys(locusContigsByG).forEach(function(g) {
                        var cCount = Object.keys(locusContigsByG[g]).length;
                        var fCount = genomeFocalContigs[g] ? Object.keys(genomeFocalContigs[g]).length : 0;
                        if (bpJuncGenomes[g] || fCount > 1 || cCount > 1 || (genomeCopies[g] || 0) > 1) {
                            multiOrJuncG[g] = true;
                        } else {
                            singleRefG[g] = true;
                        }
                    });
                    if (Object.keys(multiOrJuncG).length > 0 && Object.keys(singleRefG).length > 0) {
                        Object.keys(multiOrJuncG).forEach(function(g) {
                            eventGenomesSet[g] = true;
                            Object.keys(locusContigsByG[g] || {}).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                        Object.keys(bpJuncContigs).forEach(function(s) { eventContigsSet[s] = true; });
                        Object.keys(singleRefG).forEach(function(g) {
                            refGenomesSet[g] = true;
                            Object.keys(locusContigsByG[g] || {}).forEach(function(s) {
                                if (!eventContigsSet[s]) refContigsSet[s] = true;
                            });
                        });
                    } else {
                        focalIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                            if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                        activeEdgeIds.forEach(function(eid) {
                            var e = GexfJS.graph.edgeLookup[eid];
                            if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                            if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                    }
                } else if (type === 'translocation_bridges') {
                    eventRoleTitle = 'Translocation / Replicon Bridge Carriers';
                    refRoleTitle = 'Unbridged / Single-Block Reference';
                    var transBoolAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['translocation_bridge'] : undefined;
                    var hasExplicitTransPath = focalIds.some(function(nid) {
                        var n = nodeById[nid];
                        return Boolean(n && n.attributes && typeof transBoolAttrId !== 'undefined' && String(n.attributes[transBoolAttrId]).toLowerCase() === 'true');
                    });

                    if (hasExplicitTransPath) {
                        focalIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                            if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                        activeEdgeIds.forEach(function(eid) {
                            var e = GexfJS.graph.edgeLookup[eid];
                            if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                            if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                        });
                    } else {
                        // Cross-Replicon Hub / Shared Block Bridge (block == 'Replicon Bridge'):
                        // Identify genomes that actually span >= 2 distinct Major Blocks (Block_*) or >= 2 contigs across this hub,
                        // separating true cross-block carrier genomes from single-block reference genomes that pass straight through.
                        var nodeBlkAttrId = GexfJS._node_attr_value && (GexfJS._node_attr_value['block_name'] || GexfJS._node_attr_value['block_id'] || GexfJS._node_attr_value['block']);
                        var locusContigsByGen = {};
                        var locusMajorBlocksByGen = {};
                        focalIds.concat(anchorIds).forEach(function(nid) {
                            var n = nodeById[nid];
                            if (!n) return;
                            var majorBlks = [];
                            if (typeof nodeBlkAttrId !== 'undefined' && n.attributes && n.attributes[nodeBlkAttrId] != null) {
                                String(n.attributes[nodeBlkAttrId]).split(',').forEach(function(b) {
                                    var bt = b.trim();
                                    if (bt.indexOf('Block_') === 0) majorBlks.push(bt);
                                });
                            }
                            if (n.sequences) {
                                Object.keys(n.sequences).forEach(function(s) {
                                    var g = contigToGenome[s];
                                    if (g) {
                                        if (!locusContigsByGen[g]) locusContigsByGen[g] = {};
                                        locusContigsByGen[g][s] = true;
                                        if (!locusMajorBlocksByGen[g]) locusMajorBlocksByGen[g] = {};
                                        majorBlks.forEach(function(mb) { locusMajorBlocksByGen[g][mb] = true; });
                                    }
                                });
                            }
                            if (n.genomes && majorBlks.length > 0) {
                                Object.keys(n.genomes).forEach(function(g) {
                                    if (!locusMajorBlocksByGen[g]) locusMajorBlocksByGen[g] = {};
                                    majorBlks.forEach(function(mb) { locusMajorBlocksByGen[g][mb] = true; });
                                });
                            }
                        });
                        var crossBlockG = {};
                        var singleBlockG = {};
                        Object.keys(locusContigsByGen).forEach(function(g) {
                            var mbCount = locusMajorBlocksByGen[g] ? Object.keys(locusMajorBlocksByGen[g]).length : 0;
                            var fCount = genomeFocalContigs[g] ? Object.keys(genomeFocalContigs[g]).length : 0;
                            if (mbCount >= 2 || fCount >= 2) {
                                crossBlockG[g] = true;
                            } else {
                                singleBlockG[g] = true;
                            }
                        });
                        if (Object.keys(crossBlockG).length > 0 && Object.keys(singleBlockG).length > 0) {
                            Object.keys(crossBlockG).forEach(function(g) {
                                eventGenomesSet[g] = true;
                                Object.keys(locusContigsByGen[g] || {}).forEach(function(s) { eventContigsSet[s] = true; });
                            });
                            Object.keys(singleBlockG).forEach(function(g) {
                                refGenomesSet[g] = true;
                                Object.keys(locusContigsByGen[g] || {}).forEach(function(s) {
                                    if (!eventContigsSet[s]) refContigsSet[s] = true;
                                });
                            });
                        } else {
                            focalIds.forEach(function(nid) {
                                var n = nodeById[nid];
                                if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                                if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                            });
                            activeEdgeIds.forEach(function(eid) {
                                var e = GexfJS.graph.edgeLookup[eid];
                                if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                                if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                            });
                        }
                    }
                } else {
                    // Superbubbles, Alt Paths
                    if (type === 'superbubbles') {
                        eventRoleTitle = 'Interior Allele / Cassette Carriers';
                        refRoleTitle = 'Conserved Boundary / Alternate Carriers';
                    } else if (type === 'alt_paths') {
                        eventRoleTitle = 'Accessory Island / Indel Carriers';
                        refRoleTitle = 'Backbone Reference (Without Detour)';
                    }

                    focalIds.forEach(function(nid) {
                        var n = nodeById[nid];
                        if (n && n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                        if (n && n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                    });
                    activeEdgeIds.forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (e && e.genomes) Object.keys(e.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                        if (e && e.sequences) Object.keys(e.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                    });
                }

                // Any genome/contig on the flanking anchors not already in eventGenomesSet/eventContigsSet is part of the flanking reference context;
                // anchor contigs belonging to an event-only genome stay in eventContigsSet so all locus contigs of that genome remain grouped together.
                // (Skip for scaffold_event_id loci in 'breaks' where target broken contigs and bridging reference contigs are already strictly determined.)
                if (!(type === 'breaks' && c.scaffoldEventId)) {
                    Object.keys(allAnchorGenomes).forEach(function(g) {
                        if (!eventGenomesSet[g]) refGenomesSet[g] = true;
                    });
                    Object.keys(allAnchorContigs).forEach(function(s) {
                        if (eventContigsSet[s] || refContigsSet[s]) return;
                        var g = contigToGenome[s];
                        if (g && eventGenomesSet[g] && !refGenomesSet[g]) {
                            eventContigsSet[s] = true;
                        } else {
                            refContigsSet[s] = true;
                        }
                    });
                }

                // Union of all genomes and contigs involved in this locus (Event + Flanking Anchor Reference)
                var allLocusGenomes = {};
                var allLocusContigs = {};
                Object.keys(eventGenomesSet).forEach(function(g) { allLocusGenomes[g] = true; });
                Object.keys(refGenomesSet).forEach(function(g) { allLocusGenomes[g] = true; });
                Object.keys(eventContigsSet).forEach(function(s) { allLocusContigs[s] = true; });
                Object.keys(refContigsSet).forEach(function(s) { allLocusContigs[s] = true; });

                // Build a concise human-readable locus summary label
                var pickLabels = function(ids) {
                    var named = [];
                    var fallback = [];
                    ids.forEach(function(nid) {
                        var n = nodeById[nid];
                        if (!n) return;
                        var lbl = String(n.label || n.id).trim();
                        if (lbl.toLowerCase().indexOf('hypothetical') === -1 && lbl.toLowerCase().indexOf('fig|') === -1) {
                            if (named.indexOf(lbl) === -1) named.push(lbl);
                        } else if (fallback.indexOf(lbl) === -1) {
                            fallback.push(lbl);
                        }
                    });
                    return named.length > 0 ? named : fallback;
                };

                var labelSourceIds = (type === 'breaks' && scaffoldEndpointIds.length > 0) ? scaffoldEndpointIds.concat(scaffoldGapIds) : focalIds;
                var repLabels = pickLabels(labelSourceIds);
                if (repLabels.length === 0 || (repLabels.length === 1 && repLabels[0].toLowerCase().indexOf('hypothetical') !== -1 && anchorIds.length > 0)) {
                    var anchorLabels = pickLabels(anchorIds);
                    if (anchorLabels.length > 0) repLabels = anchorLabels;
                }
                var shortTitle = repLabels.slice(0, 2).map(function(l) {
                    return l.length > 26 ? l.substr(0, 24) + '...' : l;
                }).join(' / ');
                if (!shortTitle) shortTitle = 'Node ' + focalIds[0];

                var evGenCount = Object.keys(eventGenomesSet).length;
                var totGenCount = Object.keys(allLocusGenomes).length;

                // Collect backend annotation IDs across focal nodes and active edges
                var famAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['family'] : undefined;
                var edgeSbAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['superbubble_id'] : undefined;
                var edgeAltAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['alt_path_event_id'] : undefined;
                var edgeBrAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['bridge_event_id'] : undefined;
                var edgeScafAttrId = GexfJS._edge_attr_value ? GexfJS._edge_attr_value['scaffold_event_id'] : undefined;

                var collectCsvIds = function(nodeAttr, edgeAttr) {
                    var idSet = {};
                    if (typeof nodeAttr !== 'undefined') {
                        focalIds.forEach(function(nid) {
                            var n = nodeById[nid];
                            var val = (n && n.attributes && n.attributes[nodeAttr] != null) ? String(n.attributes[nodeAttr]).trim() : '';
                            if (val && val !== 'None' && val !== '0') {
                                val.split(',').forEach(function(tok) {
                                    var t = tok.trim();
                                    if (t && t !== 'None' && t !== '0') idSet[t] = true;
                                });
                            }
                        });
                    }
                    if (typeof edgeAttr !== 'undefined') {
                        activeEdgeIds.forEach(function(eid) {
                            var e = GexfJS.graph.edgeLookup ? GexfJS.graph.edgeLookup[eid] : null;
                            var val = (e && e.attributes && e.attributes[edgeAttr] != null) ? String(e.attributes[edgeAttr]).trim() : '';
                            if (val && val !== 'None' && val !== '0') {
                                val.split(',').forEach(function(tok) {
                                    var t = tok.trim();
                                    if (t && t !== 'None' && t !== '0') idSet[t] = true;
                                });
                            }
                        });
                    }
                    return Object.keys(idSet).sort(function(a, b) {
                        var na = parseInt(a, 10), nb = parseInt(b, 10);
                        if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
                        return String(a).localeCompare(String(b));
                    });
                };

                var cnvClusters = collectCsvIds(cnvAttrId, undefined);
                var superbubbleIds = collectCsvIds(sbAttrId, edgeSbAttrId);
                var altPathIds = collectCsvIds(altEvAttrId, edgeAltAttrId);
                var bridgeEventIds = collectCsvIds(brEvAttrId, edgeBrAttrId);
                var scaffoldEventIds = (type === 'breaks' && c.scaffoldEventId)
                    ? [String(c.scaffoldEventId)]
                    : collectCsvIds(scafEvAttrId, edgeScafAttrId);

                var formatIdList = function(prefix, arr, maxShow) {
                    if (!arr || arr.length === 0) return '';
                    var limit = maxShow || 3;
                    var shown = arr.slice(0, limit).map(function(x) { return '#' + x; }).join(', ');
                    if (arr.length > limit) shown += ' +' + (arr.length - limit);
                    return prefix + ' ' + shown;
                };

                var backendIdBadge = '';
                var backendIdSummary = '';
                if (type === 'tandem_repeats' || type === 'fragmented_paralogs' || type === 'remote_cnv') {
                    if (cnvClusters.length > 0) {
                        backendIdBadge = formatIdList('CNV', cnvClusters, 3);
                        backendIdSummary = 'cnv_cluster_id = ' + cnvClusters.join(', ') + ' (CNV_Cluster_ID in *_mobilized_gene_families.tsv)';
                    }
                } else if (type === 'superbubbles') {
                    if (superbubbleIds.length > 0) {
                        backendIdBadge = formatIdList('SB', superbubbleIds, 3);
                        backendIdSummary = 'superbubble_id = ' + superbubbleIds.join(', ') + ' (Superbubble_ID in *_superbubbles.tsv)';
                    } else if (altPathIds.length > 0) {
                        backendIdBadge = formatIdList('AltPath', altPathIds, 3);
                        backendIdSummary = 'alt_path_event_id = ' + altPathIds.join(', ');
                    }
                } else if (type === 'alt_paths') {
                    if (altPathIds.length > 0) {
                        backendIdBadge = formatIdList('AltPath', altPathIds, 3);
                        backendIdSummary = 'alt_path_event_id = ' + altPathIds.join(', ');
                    }
                } else if (type === 'translocation_bridges') {
                    if (bridgeEventIds.length > 0) {
                        backendIdBadge = formatIdList('Bridge', bridgeEventIds, 3);
                        backendIdSummary = 'Translocation Bridge Path · bridge_event_id = ' + bridgeEventIds.join(', ');
                    } else {
                        backendIdBadge = 'Replicon Hub';
                        backendIdSummary = 'Cross-Replicon Hub / Shared Block Bridge (block = Replicon Bridge; Node IDs: ' +
                            focalIds.slice(0, 6).map(function(x) { return '#' + x; }).join(', ') +
                            (focalIds.length > 6 ? ' ...' : '') + ')';
                    }
                } else if (type === 'breaks') {
                    if (scaffoldEventIds.length > 0) {
                        backendIdBadge = formatIdList('Scaffold', scaffoldEventIds, 3);
                        backendIdSummary = 'scaffold_event_id = ' + scaffoldEventIds.join(', ') + ' (Scaffold_Event_ID in *_scaffold_recommendations.tsv)';
                    } else if (focalIds.length > 0) {
                        backendIdBadge = formatIdList('Break Node', focalIds, 2);
                        backendIdSummary = 'assembly_repeat_break = true on Node ID(s): ' + focalIds.map(function(x) { return '#' + x; }).join(', ');
                    }
                }
                if (!backendIdBadge) {
                    if (cnvClusters.length > 0) {
                        backendIdBadge = formatIdList('CNV', cnvClusters, 2);
                        backendIdSummary = 'cnv_cluster_id = ' + cnvClusters.join(', ');
                    } else if (superbubbleIds.length > 0) {
                        backendIdBadge = formatIdList('SB', superbubbleIds, 2);
                        backendIdSummary = 'superbubble_id = ' + superbubbleIds.join(', ');
                    } else if (altPathIds.length > 0) {
                        backendIdBadge = formatIdList('AltPath', altPathIds, 2);
                        backendIdSummary = 'alt_path_event_id = ' + altPathIds.join(', ');
                    } else if (bridgeEventIds.length > 0) {
                        backendIdBadge = formatIdList('Bridge', bridgeEventIds, 2);
                        backendIdSummary = 'bridge_event_id = ' + bridgeEventIds.join(', ');
                    } else if (scaffoldEventIds.length > 0) {
                        backendIdBadge = formatIdList('Scaffold', scaffoldEventIds, 2);
                        backendIdSummary = 'scaffold_event_id = ' + scaffoldEventIds.join(', ');
                    } else if (focalIds.length > 0) {
                        backendIdBadge = formatIdList('Node', focalIds, 2);
                        backendIdSummary = 'Node IDs: ' + focalIds.slice(0, 8).map(function(x) { return '#' + x; }).join(', ') + (focalIds.length > 8 ? ' ...' : '');
                    }
                }

                // Group focal nodes into Paralog / CNV Groups (by cnv_cluster_id or protein family) and assign A1/A2, B1/B2 badges for CNV views,
                // or assign C1/C2 Contig Break Endpoint badges for Repeat Breaks & Scaffolds ('breaks').
                var paralogGroups = [];
                var nodeBadges = {};
                var nodeParalogInfo = {};
                var isCnvPhenom = (type === 'tandem_repeats' || type === 'fragmented_paralogs' || type === 'remote_cnv');

                if (type === 'breaks') {
                    if (scaffoldEndpointIds.length === 1) {
                        nodeBadges[scaffoldEndpointIds[0]] = 'C1/2';
                    } else if (scaffoldEndpointIds.length >= 2) {
                        scaffoldEndpointIds.forEach(function(nid, idx) {
                            nodeBadges[nid] = 'C' + (idx + 1);
                        });
                    } else {
                        focalIds.forEach(function(nid, idx) {
                            nodeBadges[nid] = 'B' + (idx + 1);
                        });
                    }
                } else if (isCnvPhenom) {
                    var rawGroupsByKey = {};
                    focalIds.forEach(function(nid) {
                        var n = nodeById[nid];
                        if (!n) return;
                        var cnvVal = (typeof cnvAttrId !== 'undefined' && n.attributes && n.attributes[cnvAttrId] != null)
                            ? String(n.attributes[cnvAttrId]).trim()
                            : '';
                        if (cnvVal === '0' || cnvVal === 'None') cnvVal = '';
                        var famVal = (typeof famAttrId !== 'undefined' && n.attributes && n.attributes[famAttrId] != null)
                            ? String(n.attributes[famAttrId]).trim()
                            : '';
                        if (famVal === 'None') famVal = '';
                        var gKey = cnvVal ? ('cnv_' + cnvVal) : (famVal ? ('fam_' + famVal) : ('node_' + nid));
                        if (!rawGroupsByKey[gKey]) {
                            rawGroupsByKey[gKey] = {
                                key: gKey,
                                cnvClusterId: cnvVal || null,
                                familyId: famVal || null,
                                label: String(n.label || famVal || ('Node ' + nid)),
                                nodeIds: []
                            };
                        }
                        rawGroupsByKey[gKey].nodeIds.push(nid);
                    });

                    Object.keys(rawGroupsByKey).forEach(function(gk) {
                        var grp = rawGroupsByKey[gk];
                        grp.nodeIds.sort(function(a, b) {
                            var na = nodeById[a], nb = nodeById[b];
                            var ga = (na && na.genomes) ? Object.keys(na.genomes).length : 0;
                            var gb = (nb && nb.genomes) ? Object.keys(nb.genomes).length : 0;
                            if (gb !== ga) return gb - ga;
                            var ia = parseInt(a, 10), ib = parseInt(b, 10);
                            if (!isNaN(ia) && !isNaN(ib) && ia !== ib) return ia - ib;
                            return String(a).localeCompare(String(b));
                        });
                        var maxGrpCopies = 1;
                        var cKey = grp.cnvClusterId ? ('cnv_' + grp.cnvClusterId) : null;
                        if (cKey) {
                            Object.keys(clusterCopiesByGenome).forEach(function(gid) {
                                var cCnt = clusterCopiesByGenome[gid] && clusterCopiesByGenome[gid][cKey];
                                if (cCnt && cCnt > maxGrpCopies) maxGrpCopies = cCnt;
                            });
                        } else {
                            var perG = {};
                            grp.nodeIds.forEach(function(nid) {
                                var n = nodeById[nid];
                                if (n && n.featureMap) {
                                    for (var gid in n.featureMap) {
                                        if (gid === 'info') continue;
                                        var cMap = n.featureMap[gid];
                                        for (var sid in cMap) {
                                            var fArr = cMap[sid];
                                            perG[gid] = (perG[gid] || 0) + (Array.isArray(fArr) ? fArr.length : 1);
                                        }
                                    }
                                }
                            });
                            Object.keys(perG).forEach(function(gid) {
                                if (perG[gid] > maxGrpCopies) maxGrpCopies = perG[gid];
                            });
                        }
                        grp.maxCopies = maxGrpCopies;
                        grp.isDuplicated = Boolean(grp.nodeIds.length > 1 || maxGrpCopies > 1 || grp.cnvClusterId);
                        paralogGroups.push(grp);
                    });

                    paralogGroups.sort(function(a, b) {
                        if (b.nodeIds.length !== a.nodeIds.length) return b.nodeIds.length - a.nodeIds.length;
                        if (b.maxCopies !== a.maxCopies) return b.maxCopies - a.maxCopies;
                        var ca = parseInt(a.cnvClusterId || '999999', 10);
                        var cb = parseInt(b.cnvClusterId || '999999', 10);
                        if (!isNaN(ca) && !isNaN(cb) && ca !== cb) return ca - cb;
                        return String(a.key).localeCompare(String(b.key));
                    });

                    var toGroupLetters = function(idx) {
                        var s = '';
                        var n = idx;
                        while (n >= 0) {
                            s = String.fromCharCode(65 + (n % 26)) + s;
                            n = Math.floor(n / 26) - 1;
                        }
                        return s;
                    };

                    paralogGroups.forEach(function(grp, gIdx) {
                        var letter = toGroupLetters(gIdx);
                        grp.groupLetter = letter;
                        grp.nodeBadges = {};
                        grp.nodeIds.forEach(function(nid, nIdx) {
                            var badge = letter + (nIdx + 1);
                            nodeBadges[nid] = badge;
                            grp.nodeBadges[nid] = badge;
                            nodeParalogInfo[nid] = {
                                badge: badge,
                                groupLetter: letter,
                                copyIndex: nIdx + 1,
                                groupSize: grp.nodeIds.length,
                                cnvClusterId: grp.cnvClusterId,
                                familyId: grp.familyId,
                                maxCopies: grp.maxCopies
                            };
                        });
                    });
                }

                // For Remote CNV Clusters, partition focalIds into spatially distinct copy sites (<= 4 hops)
                var remoteSites = [];
                if (type === 'remote_cnv' && focalIds.length > 1) {
                    var sParent = {};
                    var inFocal = {};
                    focalIds.forEach(function(id) { sParent[id] = id; inFocal[id] = true; });
                    var sFind = function(x) {
                        while (sParent[x] !== x) {
                            sParent[x] = sParent[sParent[x]];
                            x = sParent[x];
                        }
                        return x;
                    };
                    focalIds.forEach(function(startId) {
                        var q = [{ id: startId, d: 0 }];
                        var seen = {};
                        seen[startId] = true;
                        for (var qi = 0; qi < q.length; qi++) {
                            var item = q[qi];
                            if (item.d >= 4) continue;
                            var inc = adjEdgesByNodeId[item.id] || [];
                            for (var ii = 0; ii < inc.length; ii++) {
                                var nb = inc[ii].neighborId;
                                if (!seen[nb]) {
                                    seen[nb] = true;
                                    if (inFocal[nb]) {
                                        var ra = sFind(startId), rb = sFind(nb);
                                        if (ra !== rb) sParent[ra] = rb;
                                    }
                                    q.push({ id: nb, d: item.d + 1 });
                                }
                            }
                        }
                    });
                    var siteGroups = {};
                    focalIds.forEach(function(id) {
                        var r = sFind(id);
                        if (!siteGroups[r]) siteGroups[r] = [];
                        siteGroups[r].push(id);
                    });
                    var blockAttrId = GexfJS._node_attr_value ? GexfJS._node_attr_value['block'] : undefined;
                    Object.keys(siteGroups).forEach(function(rk) {
                        var sFocal = siteGroups[rk];
                        var sAnchors = {};
                        var sBlocks = {};
                        sFocal.forEach(function(fid) {
                            var nObj = nodeById[fid];
                            if (nObj && nObj.attributes && typeof blockAttrId !== 'undefined' && nObj.attributes[blockAttrId]) {
                                var bVal = String(nObj.attributes[blockAttrId]).trim();
                                if (bVal && bVal !== 'None') sBlocks[bVal] = true;
                            }
                            (adjEdgesByNodeId[fid] || []).forEach(function(item) {
                                if (!inFocal[item.neighborId]) sAnchors[item.neighborId] = true;
                            });
                        });
                        var blkKeys = Object.keys(sBlocks);
                        remoteSites.push({
                            focalNodeIds: sFocal,
                            anchorNodeIds: Object.keys(sAnchors),
                            blockLabel: blkKeys.length > 0 ? blkKeys.join('/') : 'Locus'
                        });
                    });
                    remoteSites.sort(function(a, b) { return b.focalNodeIds.length - a.focalNodeIds.length; });
                }

                loci.push({
                    focalNodeIds: focalIds,
                    anchorNodeIds: anchorIds,
                    scaffoldEndpointIds: scaffoldEndpointIds,
                    scaffoldGapIds: scaffoldGapIds,
                    activeEdgeIds: activeEdgeIds,
                    referenceEdgeIds: Object.keys(referenceEdgeSet),
                    eventGenomes: Object.keys(eventGenomesSet),
                    eventContigs: Object.keys(eventContigsSet),
                    refGenomes: Object.keys(refGenomesSet),
                    refContigs: Object.keys(refContigsSet),
                    allLocusContigs: allLocusContigs,
                    eventOnlyContigs: eventContigsSet,
                    genomeCopies: genomeCopies,
                    genomeFocalContigs: genomeFocalContigs,
                    contigToGenome: contigToGenome,
                    eventRoleTitle: eventRoleTitle,
                    refRoleTitle: refRoleTitle,
                    genomeCount: evGenCount || totGenCount,
                    totalLocusGenomes: totGenCount,
                    contigCount: Object.keys(eventContigsSet).length || Object.keys(allLocusContigs).length,
                    totalLocusContigs: Object.keys(allLocusContigs).length,
                    shortTitle: shortTitle,
                    cnvClusters: cnvClusters,
                    superbubbleIds: superbubbleIds,
                    altPathIds: altPathIds,
                    bridgeEventIds: bridgeEventIds,
                    scaffoldEventIds: scaffoldEventIds,
                    backendIdBadge: backendIdBadge,
                    backendIdSummary: backendIdSummary,
                    paralogGroups: paralogGroups,
                    nodeBadges: nodeBadges,
                    nodeParalogInfo: nodeParalogInfo,
                    remoteSites: remoteSites,
                    relatedParalogLoci: [],
                    nodeIdxById: nodeIdxById,
                    nodeById: nodeById
                });
            });

            // Sort loci: largest / most connected first, then by genome count
            loci.sort(function(a, b) {
                var scoreA = a.focalNodeIds.length * 2 + a.activeEdgeIds.length;
                var scoreB = b.focalNodeIds.length * 2 + b.activeEdgeIds.length;
                if (scoreB !== scoreA) return scoreB - scoreA;
                return b.genomeCount - a.genomeCount;
            });

            loci.forEach(function(loc, idx) {
                loc.index = idx;
                var siteTag = (loc.remoteSites && loc.remoteSites.length > 1) ? (loc.remoteSites.length + ' sites, ') : '';
                var idTag = loc.backendIdBadge ? (' [' + loc.backendIdBadge + ']') : '';
                loc.dropdownLabel = '#' + (idx + 1) + idTag + ': ' + loc.shortTitle + ' (' + siteTag + loc.focalNodeIds.length + (loc.focalNodeIds.length === 1 ? ' gene, ' : ' genes, ') + loc.genomeCount + ' gen)';
            });

            // Cross-reference spatially separated loci that share any cnv_cluster_id
            for (var li = 0; li < loci.length; li++) {
                var lA = loci[li];
                if (!lA.cnvClusters || lA.cnvClusters.length === 0) continue;
                var setA = {};
                lA.cnvClusters.forEach(function(cid) { setA[cid] = true; });
                for (var lj = 0; lj < loci.length; lj++) {
                    if (li === lj) continue;
                    var lB = loci[lj];
                    if (!lB.cnvClusters || lB.cnvClusters.length === 0) continue;
                    var shared = lB.cnvClusters.filter(function(cid) { return Boolean(setA[cid]); });
                    if (shared.length > 0) {
                        lA.relatedParalogLoci.push({
                            index: lB.index,
                            shortTitle: lB.shortTitle,
                            sharedClusters: shared
                        });
                    }
                }
            }

            return loci;
        },

        getRoleGenomeContigs: function(loc, isEvent, phenomType) {
            if (!loc) return { gKeys: [], byGenome: {} };
            var gids = isEvent ? (loc.eventGenomes || []) : (loc.refGenomes || []);
            var cids = isEvent ? (loc.eventContigs || []) : (loc.refContigs || []);
            var oppositeContigSet = {};
            var oppList = isEvent ? (loc.refContigs || []) : (loc.eventContigs || []);
            oppList.forEach(function(c) { oppositeContigSet[c] = true; });

            var byGenome = {};
            cids.forEach(function(cid) {
                var gid = (loc.contigToGenome && loc.contigToGenome[cid]) ? loc.contigToGenome[cid] : 'unknown';
                if (!byGenome[gid]) byGenome[gid] = [];
                if (byGenome[gid].indexOf(cid) === -1) byGenome[gid].push(cid);
            });
            gids.forEach(function(gid) {
                if (!byGenome[gid]) byGenome[gid] = [];
                Object.keys(loc.allLocusContigs || {}).forEach(function(cid) {
                    if (loc.contigToGenome && loc.contigToGenome[cid] === gid && !oppositeContigSet[cid]) {
                        if (byGenome[gid].indexOf(cid) === -1) byGenome[gid].push(cid);
                    }
                });
                if (byGenome[gid].length === 0) {
                    Object.keys(loc.allLocusContigs || {}).forEach(function(cid) {
                        if (loc.contigToGenome && loc.contigToGenome[cid] === gid && byGenome[gid].indexOf(cid) === -1) {
                            byGenome[gid].push(cid);
                        }
                    });
                }
            });

            var gKeys = Object.keys(byGenome);
            var preferMultiContigEvent = Boolean(
                isEvent && (phenomType === 'fragmented_paralogs' || phenomType === 'breaks' || phenomType === 'rearrangements' || phenomType === 'translocation_bridges') &&
                gKeys.some(function(g) { return (byGenome[g] || []).length >= 2; })
            );
            var preferHighCopyEvent = Boolean(
                isEvent && (phenomType === 'tandem_repeats' || phenomType === 'remote_cnv') && loc.genomeCopies
            );
            var totalAssemblyContigs = function(gid) {
                if (window.GexfJS && GexfJS.graph && GexfJS.graph.contig_map && GexfJS.graph.contig_map[gid]) {
                    return GexfJS.graph.contig_map[gid].length;
                }
                return 999999;
            };

            gKeys.sort(function(a, b) {
                var lenA = (byGenome[a] || []).length;
                var lenB = (byGenome[b] || []).length;
                if ((lenA === 0) !== (lenB === 0)) return lenA === 0 ? 1 : -1;
                if (preferHighCopyEvent) {
                    var copA = (loc.genomeCopies && loc.genomeCopies[a]) ? loc.genomeCopies[a] : 0;
                    var copB = (loc.genomeCopies && loc.genomeCopies[b]) ? loc.genomeCopies[b] : 0;
                    if (copB !== copA) return copB - copA;
                }
                if (preferMultiContigEvent) {
                    var multiA = lenA >= 2 ? 0 : 1;
                    var multiB = lenB >= 2 ? 0 : 1;
                    if (multiA !== multiB) return multiA - multiB;
                }
                if (lenA !== lenB) return lenA - lenB;
                var totA = totalAssemblyContigs(a);
                var totB = totalAssemblyContigs(b);
                if (totA !== totB) return totA - totB;
                return String(a).localeCompare(String(b));
            });

            return { gKeys: gKeys, byGenome: byGenome };
        },

        getDefaultLocusSpotlightContigs: function(loc, phenomType) {
            // Note: For CNV phenomena (tandem_repeats, fragmented_paralogs, remote_cnv), do NOT auto-spotlight
            // a single contig on locus selection, because spotlighting a single genome dims out paralog copies
            // carried by other genomes in the locus. Instead, show all paralog copies (A1, A2, B1, B2...) in purple
            // by default and let the user click any genome/contig in the panel to spotlight its specific walk.
            var exemplarTypes = {
                'rearrangements': true,
                'rearrangement_junctions': true,
                'translocation_bridges': true,
                'inversions': true,
                'breaks': true
            };
            if (!loc || !exemplarTypes[phenomType]) return {};

            var spot = {};
            var evRole = this.getRoleGenomeContigs(loc, true, phenomType);
            var refRole = this.getRoleGenomeContigs(loc, false, phenomType);

            var pickedEvGid = null;
            for (var i = 0; i < evRole.gKeys.length; i++) {
                var eg = evRole.gKeys[i];
                if (evRole.byGenome[eg] && evRole.byGenome[eg].length > 0) {
                    pickedEvGid = eg;
                    evRole.byGenome[eg].forEach(function(cid) {
                        spot[cid] = 'event';
                    });
                    break;
                }
            }

            var pickedRefGid = null;
            for (var j = 0; j < refRole.gKeys.length; j++) {
                var rg = refRole.gKeys[j];
                if (rg === pickedEvGid) continue;
                if (refRole.byGenome[rg] && refRole.byGenome[rg].length > 0) {
                    pickedRefGid = rg;
                    refRole.byGenome[rg].forEach(function(cid) {
                        if (!spot[cid]) spot[cid] = 'reference';
                    });
                    break;
                }
            }
            if (!pickedRefGid) {
                for (var k = 0; k < refRole.gKeys.length; k++) {
                    var rg2 = refRole.gKeys[k];
                    if (refRole.byGenome[rg2] && refRole.byGenome[rg2].length > 0) {
                        refRole.byGenome[rg2].forEach(function(cid) {
                            if (!spot[cid]) spot[cid] = 'reference';
                        });
                        break;
                    }
                }
            }

            return spot;
        },

        applyPhenomenonLocusState: function(autoPan) {
            if (!window.GexfJS || !GexfJS.params || !GexfJS.graph) return;
            var phenomLoci = GexfJS.params.phenomenonLoci || [];
            var phenomIdx = (GexfJS.params.activePhenomenon && typeof GexfJS.params.activeLocusIndex === 'number') ? GexfJS.params.activeLocusIndex : -1;
            var specLoci = GexfJS.params.specialtyLoci || [];
            var specIdx = (typeof GexfJS.params.activeSpecialtyLocusIndex === 'number') ? GexfJS.params.activeSpecialtyLocusIndex : -1;

            var isSinglePhenom = (phenomIdx >= 0 && phenomIdx < phenomLoci.length);
            var isSingleSpec = (!isSinglePhenom && specIdx >= 0 && specIdx < specLoci.length);
            var focusedLoc = isSinglePhenom ? phenomLoci[phenomIdx] : (isSingleSpec ? specLoci[specIdx] : null);
            var isSingleAny = Boolean(focusedLoc);

            var hlColor = GexfJS.params.highlightColorOverride || '#d500f9';
            var phenomFilter = GexfJS.params.phenomFilterMode || GexfJS.params.locusFilterMode || 'locus';
            var specFilter = GexfJS.params.specialtyFilterMode || 'locus';
            var filterMode = isSingleSpec ? specFilter : phenomFilter; // 'locus' (Event + Ref), 'event' (Event only), 'subgraph', or 'off'
            GexfJS.params.locusFilterMode = filterMode;

            var activePhenom = GexfJS.params.activePhenomenon;
            var isCnvPhenom = (activePhenom === 'tandem_repeats' || activePhenom === 'fragmented_paralogs' || activePhenom === 'remote_cnv');

            var _self = this;
            var toIdSet = function(listOrMap) {
                if (!listOrMap) return null;
                if (Array.isArray(listOrMap)) {
                    if (listOrMap.length === 0) return null;
                    var s = {};
                    for (var i = 0; i < listOrMap.length; i++) s[listOrMap[i]] = true;
                    return s;
                }
                return Object.keys(listOrMap).length > 0 ? listOrMap : null;
            };

            GexfJS.params.activeEdges = {};
            GexfJS.params.activeEdgeDirs = {};
            GexfJS.params.referenceEdgeDirs = {};
            GexfJS.params.activeNodes = {};
            GexfJS.params.anchorNodes = {};
            GexfJS.params.cnvNodeBadges = {};
            GexfJS.params.dashedEdges = {};
            GexfJS.params.referenceEdges = {};
            GexfJS.params.locusContigFilter = {};
            GexfJS.params.focusedLocusNodes = {};
            GexfJS.params.locusSpotlightActive = false;
            GexfJS.params.locusNodeSpotlight = {};
            GexfJS.params.locusEdgeSpotlight = {};
            GexfJS.params.activeNode = -1;
            GexfJS.params.currentNode = -1;
            this.rebuildPinnedElements();

            this._activeHighlightedPathKey = null;
            GexfJS.params.focusLocusActive = isSingleAny;
            GexfJS.params.specialtyLocusVisitActive = Boolean(isSingleSpec);
            GexfJS.params.specialtyLocusColor = (isSingleSpec && focusedLoc) ? (focusedLoc.primaryColor || '#d32f2f') : null;

            // 1. Apply Graph Annotation phenomenon highlight layer (global or single focused phenomenon locus)
            if (activePhenom && phenomLoci.length > 0) {
                var targetPhenomLoci = isSinglePhenom ? [phenomLoci[phenomIdx]] : phenomLoci;
                targetPhenomLoci.forEach(function(loc) {
                    var evContigSet = (!isSinglePhenom && activePhenom === 'inversions')
                        ? toIdSet(loc.allLocusContigs)
                        : toIdSet(loc.eventOnlyContigs || loc.eventContigs);
                    var evGenomeSet = (!isSinglePhenom && activePhenom === 'inversions')
                        ? null
                        : toIdSet(loc.eventGenomes);
                    var refContigSet = toIdSet(loc.refContigs);
                    var refGenomeSet = toIdSet(loc.refGenomes);
                    var allLocContigs = toIdSet(loc.allLocusContigs);

                    loc.focalNodeIds.forEach(function(nid) {
                        GexfJS.params.activeNodes[nid] = true;
                        GexfJS.params.pinnedElements['n_' + nid] = hlColor;
                        if ((isSinglePhenom || isCnvPhenom) && loc.nodeBadges && loc.nodeBadges[nid]) {
                            GexfJS.params.cnvNodeBadges[nid] = loc.nodeBadges[nid];
                        }
                    });
                    loc.anchorNodeIds.forEach(function(aid) {
                        if (!GexfJS.params.activeNodes[aid]) {
                            GexfJS.params.anchorNodes[aid] = true;
                        }
                    });
                    loc.activeEdgeIds.forEach(function(eid) {
                        GexfJS.params.activeEdges[eid] = true;
                        GexfJS.params.pinnedElements['e_' + eid] = hlColor;
                        if (GexfJS.params.allPhenomDashedEdges && GexfJS.params.allPhenomDashedEdges[eid]) {
                            GexfJS.params.dashedEdges[eid] = true;
                        }
                        var eObj = GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[eid];
                        if (eObj) {
                            GexfJS.params.activeEdgeDirs[eid] = (GexfJS.params.activeEdgeDirs[eid] || 0) |
                                _self.computeEdgeDirMask(eObj, evContigSet, evGenomeSet, allLocContigs);
                        }
                    });
                    if (isSinglePhenom && loc.referenceEdgeIds) {
                        loc.referenceEdgeIds.forEach(function(reid) {
                            if (!GexfJS.params.activeEdges[reid]) {
                                GexfJS.params.referenceEdges[reid] = true;
                                var reObj = GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[reid];
                                if (reObj) {
                                    GexfJS.params.referenceEdgeDirs[reid] = (GexfJS.params.referenceEdgeDirs[reid] || 0) |
                                        _self.computeEdgeDirMask(reObj, refContigSet, refGenomeSet, allLocContigs);
                                }
                            }
                        });
                    }
                });
            }

            // 2. Apply Focused Single Specialty Locus layer (preserving inner node fills so Graph Annotations / Heatmaps / Blocks stay visible inside the dotted rings)
            if (isSingleSpec && focusedLoc) {
                var specEdgeCol = focusedLoc.primaryColor || '#d32f2f';
                var sEvContigSet = toIdSet(focusedLoc.eventOnlyContigs || focusedLoc.eventContigs);
                var sEvGenomeSet = toIdSet(focusedLoc.eventGenomes);
                var sRefContigSet = toIdSet(focusedLoc.refContigs);
                var sRefGenomeSet = toIdSet(focusedLoc.refGenomes);
                var sAllContigs = toIdSet(focusedLoc.allLocusContigs);
                focusedLoc.focalNodeIds.forEach(function(nid) {
                    GexfJS.params.activeNodes[nid] = true;
                });
                focusedLoc.anchorNodeIds.forEach(function(aid) {
                    if (!GexfJS.params.activeNodes[aid]) {
                        GexfJS.params.anchorNodes[aid] = true;
                    }
                });
                (focusedLoc.activeEdgeIds || []).forEach(function(eid) {
                    GexfJS.params.activeEdges[eid] = true;
                    GexfJS.params.pinnedElements['e_' + eid] = specEdgeCol;
                    var seObj = GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[eid];
                    if (seObj) {
                        GexfJS.params.activeEdgeDirs[eid] = (GexfJS.params.activeEdgeDirs[eid] || 0) |
                            _self.computeEdgeDirMask(seObj, sEvContigSet, sEvGenomeSet, sAllContigs);
                    }
                });
                if (focusedLoc.referenceEdgeIds) {
                    focusedLoc.referenceEdgeIds.forEach(function(reid) {
                        if (!GexfJS.params.activeEdges[reid]) {
                            GexfJS.params.referenceEdges[reid] = true;
                            var sreObj = GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[reid];
                            if (sreObj) {
                                GexfJS.params.referenceEdgeDirs[reid] = (GexfJS.params.referenceEdgeDirs[reid] || 0) |
                                    _self.computeEdgeDirMask(sreObj, sRefContigSet, sRefGenomeSet, sAllContigs);
                            }
                        }
                    });
                }
            }

            // Record exact focused locus node membership (focal + 1-hop anchors) for clean subgraph filtering & focused label layout
            if (isSingleAny && focusedLoc) {
                focusedLoc.focalNodeIds.forEach(function(nid) { GexfJS.params.focusedLocusNodes[nid] = true; });
                focusedLoc.anchorNodeIds.forEach(function(aid) { GexfJS.params.focusedLocusNodes[aid] = true; });
            }

            // 3. Apply dynamic contig filtering when focused on a single locus (Phenomenon or Specialty)
            if (isSingleAny && focusedLoc && filterMode !== 'off' && filterMode !== 'subgraph') {
                var sourceContigSet = (filterMode === 'event' && Object.keys(focusedLoc.eventOnlyContigs).length > 0)
                    ? focusedLoc.eventOnlyContigs
                    : focusedLoc.allLocusContigs;
                Object.keys(sourceContigSet).forEach(function(cid) {
                    GexfJS.params.locusContigFilter[cid] = true;
                });
            }

            // 4. Compute Locus Contig Spotlight (dynamic highlighting of selected contig(s) within and beyond the focused locus)
            var spotMap = isSingleSpec
                ? (GexfJS.params.specialtySpotlightContigs || {})
                : (GexfJS.params.locusSpotlightContigs || {});
            var spotContigIds = isSingleAny ? Object.keys(spotMap) : [];
            if (isSingleAny && focusedLoc && spotContigIds.length > 0) {
                var sLoc = focusedLoc;
                var contigPol = this.getContigPolarities();
                var allLocNodeIds = sLoc.focalNodeIds.concat(sLoc.anchorNodeIds);
                var locNodeSet = {};
                allLocNodeIds.forEach(function(nid) { locNodeSet[nid] = true; });

                var extractFeatInfo = function(nodeObj, cid) {
                    if (!nodeObj || !nodeObj.featureMap) return null;
                    var gid = sLoc.contigToGenome[cid];
                    var fList = null;
                    if (gid && nodeObj.featureMap[gid] && nodeObj.featureMap[gid][cid]) {
                        fList = nodeObj.featureMap[gid][cid];
                    } else {
                        for (var gKey in nodeObj.featureMap) {
                            if (gKey === 'info') continue;
                            if (nodeObj.featureMap[gKey] && nodeObj.featureMap[gKey][cid]) {
                                gid = gKey;
                                fList = nodeObj.featureMap[gKey][cid];
                                break;
                            }
                        }
                    }
                    if (!fList || !fList.length) return null;
                    var pos = null;
                    if (gid && nodeObj.featureMap.info && nodeObj.featureMap.info[gid] && nodeObj.featureMap.info[gid][cid] &&
                        nodeObj.featureMap.info[gid][cid][0] && typeof nodeObj.featureMap.info[gid][cid][0].start !== 'undefined') {
                        var st = parseInt(nodeObj.featureMap.info[gid][cid][0].start, 10);
                        if (!isNaN(st)) pos = st;
                    }
                    var pegNums = [];
                    fList.forEach(function(fid) {
                        var m = String(fid).match(/(\d+)$/);
                        if (m) pegNums.push(parseInt(m[1], 10));
                    });
                    var peg = pegNums.length > 0 ? pegNums[0] : null;
                    if (pos === null && peg !== null) pos = peg;
                    var tag = pegNums.length > 0 ? ('peg.' + pegNums.join(',')) : cid;
                    return { pos: pos, peg: peg, tag: tag };
                };

                var anyFound = false;
                GexfJS.graph.nodeList.forEach(function(nObj) {
                    if (!nObj) return;
                    var inLocus = Boolean(locNodeSet[nObj.id]);
                    var hasEv = false, hasRf = false;
                    var tags = [];
                    spotContigIds.forEach(function(cid) {
                        var role = spotMap[cid];
                        var hasSeq = Boolean(nObj.sequences && nObj.sequences[cid]);
                        var fInfo = (inLocus || hasSeq) ? extractFeatInfo(nObj, cid) : null;
                        var onNode = Boolean(hasSeq || fInfo);
                        if (onNode) {
                            if (role === 'event') hasEv = true;
                            else hasRf = true;
                            if (inLocus && fInfo && fInfo.tag && tags.indexOf(fInfo.tag) === -1) {
                                tags.push(fInfo.tag);
                            }
                        }
                    });
                    if (hasEv || hasRf) {
                        anyFound = true;
                        GexfJS.params.locusNodeSpotlight[nObj.id] = {
                            hasEvent: hasEv,
                            hasRef: hasRf,
                            inLocus: inLocus,
                            featTag: inLocus ? tags.slice(0, 2).join(' | ') : ''
                        };
                    }
                });

                GexfJS.graph.edgeList.forEach(function(e) {
                    var uNode = GexfJS.graph.nodeList[e.source];
                    var vNode = GexfJS.graph.nodeList[e.target];
                    if (!uNode || !vNode) return;
                    var inLocus = Boolean(locNodeSet[uNode.id] && locNodeSet[vNode.id]);

                    var hasEv = false, hasRf = false;
                    var evDir = 0, rfDir = 0;
                    spotContigIds.forEach(function(cid) {
                        var role = spotMap[cid];
                        var onEdge = Boolean(e.sequences && e.sequences[cid]);
                        var uInfo = (inLocus || onEdge) ? extractFeatInfo(uNode, cid) : null;
                        var vInfo = (inLocus || onEdge) ? extractFeatInfo(vNode, cid) : null;
                        if (!onEdge && inLocus && uInfo && vInfo && (GexfJS.params.activeEdges[e.id] || GexfJS.params.referenceEdges[e.id])) {
                            if ((uInfo.peg !== null && vInfo.peg !== null && Math.abs(vInfo.peg - uInfo.peg) <= 15) ||
                                (uInfo.pos !== null && vInfo.pos !== null && Math.abs(vInfo.pos - uInfo.pos) <= 15)) {
                                onEdge = true;
                            }
                        }
                        if (onEdge) {
                            var dir = 0;
                            if (uInfo && vInfo && uInfo.pos !== null && vInfo.pos !== null && uInfo.pos !== vInfo.pos) {
                                if (uInfo.peg === null || vInfo.peg === null || Math.abs(vInfo.peg - uInfo.peg) <= 50) {
                                    var rawDir = (vInfo.pos > uInfo.pos) ? 1 : -1;
                                    var cPol = (contigPol && contigPol[cid]) ? contigPol[cid] : 1;
                                    dir = rawDir * cPol;
                                }
                            }
                            if (dir === 0 && e._seqFlowMask && e._seqFlowMask[cid]) {
                                dir = (e._seqFlowMask[cid] === 1) ? 1 : ((e._seqFlowMask[cid] === 2) ? -1 : 0);
                            }
                            if (role === 'event') {
                                hasEv = true;
                                if (dir !== 0) evDir = dir;
                            } else {
                                hasRf = true;
                                if (dir !== 0) rfDir = dir;
                            }
                        }
                    });
                    if (hasEv || hasRf) {
                        GexfJS.params.locusEdgeSpotlight[e.id] = {
                            hasEvent: hasEv,
                            hasRef: hasRf,
                            inLocus: inLocus,
                            eventDir: evDir,
                            refDir: rfDir
                        };
                    }
                });

                GexfJS.params.locusSpotlightActive = anyFound;
            }

            GexfJS.params.path_active = !jQuery.isEmptyObject(GexfJS.params.activeEdges);

            // 5. Auto-pan & high-magnification auto-zoom to frame the active locus and its flanking anchors
            if (autoPan && isSingleAny && focusedLoc) {
                var loc = focusedLoc;
                var siteIdx = (isSinglePhenom && typeof GexfJS.params.activeRemoteSiteIndex === 'number') ? GexfJS.params.activeRemoteSiteIndex : -1;
                var frameNodeIds = (loc.remoteSites && siteIdx >= 0 && siteIdx < loc.remoteSites.length)
                    ? loc.remoteSites[siteIdx].focalNodeIds.concat(loc.remoteSites[siteIdx].anchorNodeIds)
                    : loc.focalNodeIds.concat(loc.anchorNodeIds);
                var xmin = 1e9, xmax = -1e9, ymin = 1e9, ymax = -1e9, count = 0;
                frameNodeIds.forEach(function(nid) {
                    var nIdx = loc.nodeIdxById[nid];
                    var n = (typeof nIdx !== 'undefined') ? GexfJS.graph.nodeList[nIdx] : null;
                    if (n && n.coords && n.coords.base) {
                        var bx = n.coords.base.x;
                        var by = n.coords.base.y;
                        var br = n.coords.base.r || 2;
                        xmin = Math.min(xmin, bx - br);
                        xmax = Math.max(xmax, bx + br);
                        ymin = Math.min(ymin, by - br);
                        ymax = Math.max(ymax, by + br);
                        count++;
                    }
                });
                if (count > 0) {
                    GexfJS.params.centreX = (xmin + xmax) / 2;
                    GexfJS.params.centreY = (ymin + ymax) / 2;
                    var rawW = Math.max(1.5, xmax - xmin);
                    var rawH = Math.max(1.5, ymax - ymin);
                    var padX = Math.max(2.5, rawW * 0.25);
                    var padY = Math.max(2.5, rawH * 0.25);
                    var spanX = rawW + padX * 2;
                    var spanY = rawH + padY * 2;
                    var gw = (GexfJS.graphZone && GexfJS.graphZone.width > 100) ? GexfJS.graphZone.width : 800;
                    var gh = (GexfJS.graphZone && GexfJS.graphZone.height > 100) ? GexfJS.graphZone.height : 600;
                    var targetScale = Math.min((gw * 0.72) / spanX, (gh * 0.72) / spanY);
                    var idealZoom = Math.round(Math.log(targetScale) / Math.log(Math.SQRT2));
                    GexfJS.params.zoomLevel = Math.max(0, Math.min(15, idealZoom));
                    if (window.$ && $("#zoomSlider").length) {
                        try { $("#zoomSlider").slider("value", GexfJS.params.zoomLevel); } catch (e) {}
                    }
                }
            }

            delete GexfJS.oldParams.zoomLevel;
        },

        getDataAPI: function() {
            var api = (window.App && window.App.dataAPI) ? String(window.App.dataAPI) : "https://www.bv-brc.org/api/";
            return api.replace(/https?:\/\/(www\.)?patricbrc\.org\/api/i, "https://www.bv-brc.org/api");
        },

        fetchManifestNames: function(contigMap) {
            this.namesLoading = true;
            this.genomeNameMap = {};
            this.sequenceNameMap = {};

            var seqIds = [];
            Object.keys(contigMap).forEach(function(gid) {
                seqIds = seqIds.concat(contigMap[gid]);
            });

            if (seqIds.length === 0) {
                this.namesLoading = false;
                return;
            }

            // Solr typically crashes if an in() clause exceeds 1024 items.
            // We cap it at 1000. Any contigs beyond 1000 will just safely 
            // fall back to displaying their raw Accession ID in the UI.
            if (seqIds.length > 1000) {
                seqIds = seqIds.slice(0, 1000);
            }

            // A single query to 'genome_sequence' returns BOTH the sequence description AND its parent genome name!
            var url = PathJoin(this.getDataAPI(), "genome_sequence");
            var query = "in(sequence_id,(" + seqIds.map(encodeURIComponent).join(",") + "))&select(sequence_id,description,genome_id,genome_name)&limit(25000)";

            xhr.post(url, {
                headers: {
                    accept: "application/json",
                    "X-Requested-With": null,
                    Authorization: authHeader()
                },
                handleAs: "json",
                data: query
            }).then(lang.hitch(this, function(records) {
                // Populate the dictionaries
                records.forEach(lang.hitch(this, function(rec) {
                    if (rec.genome_id && rec.genome_name) {
                        this.genomeNameMap[rec.genome_id] = rec.genome_name;
                    }
                    if (rec.sequence_id && rec.description) {
                        this.sequenceNameMap[rec.sequence_id] = rec.description;
                    }
                }));
                
                this.namesLoading = false;
                this.updatePhyloTreeMetadata();
                
                // Repaint the panel if the user is currently looking at the Graph Summary
                if (this.itemDetailPanel.customDisplayNode && this.itemDetailPanel.customDisplayNode.innerHTML.indexOf("Genome Manifest") !== -1) {
                    this.showDefaultSummary();
                }
            }), lang.hitch(this, function(err) {
                console.error("Failed to fetch manifest names", err);
                this.namesLoading = false;
                this.updatePhyloTreeMetadata();
                if (this.itemDetailPanel.customDisplayNode && this.itemDetailPanel.customDisplayNode.innerHTML.indexOf("Genome Manifest") !== -1) {
                    this.showDefaultSummary();
                }
            }));
        },

        getSpecialtyCategoryMeta: function() {
            return [
                {
                    property: 'Antibiotic Resistance',
                    aliases: ['Antibiotic Resistance', 'Antibiotic resistance', 'AMR'],
                    label: 'Antibiotic Resistance',
                    tag: 'AMR',
                    color: '#d32f2f',
                    bg: '#ffebee',
                    border: '#ef9a9a',
                    desc: 'Antimicrobial resistance determinants, efflux pumps & target modifications (CARD, NDARO, PATRIC)'
                },
                {
                    property: 'Drug Target',
                    aliases: ['Drug Target', 'Drug target'],
                    label: 'Drug Target',
                    tag: 'DT',
                    color: '#3949ab',
                    bg: '#e8eaf6',
                    border: '#9fa8da',
                    desc: 'Known and potential pharmacological drug targets (DrugBank, TTD)'
                },
                {
                    property: 'Human Homolog',
                    aliases: ['Human Homolog', 'Human homolog'],
                    label: 'Human Homolog',
                    tag: 'HUM',
                    color: '#c2185b',
                    bg: '#fce4ec',
                    border: '#f48fb1',
                    desc: 'Bacterial proteins with significant sequence homology to human host proteins'
                },
                {
                    property: 'Metal Resistance',
                    aliases: ['Metal Resistance', 'Metal resistance'],
                    label: 'Metal Resistance',
                    tag: 'MTL',
                    color: '#6d4c41',
                    bg: '#efebe9',
                    border: '#bcaaa4',
                    desc: 'Heavy metal and biocide resistance genes (BacMet)'
                },
                {
                    property: 'Transporter',
                    aliases: ['Transporter', 'transporter'],
                    label: 'Transporter',
                    tag: 'TRP',
                    color: '#00897b',
                    bg: '#e0f2f1',
                    border: '#80cbc4',
                    desc: 'Membrane transport systems and efflux/influx channels (TCDB)'
                },
                {
                    property: 'Virulence Factor',
                    aliases: ['Virulence Factor', 'Virulence factor', 'Virulance factor', 'Virulance Factor', 'Virulence Factors', 'Virulance factors'],
                    label: 'Virulence Factor',
                    tag: 'VF',
                    color: '#e65100',
                    bg: '#fff3e0',
                    border: '#ffcc80',
                    desc: 'Pathogenicity determinants, toxins, adhesins & secretion effectors (VFDB, PATRIC_VF, Victors)'
                }
            ];
        },

        normalizeSpecialtyProperty: function(rawProp) {
            if (!rawProp) return null;
            var p = String(rawProp).trim();
            if (!p) return null;
            var norm = p.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase();
            if (/^virul[ae]nce\s*factors?$/.test(norm)) {
                return 'Virulence Factor';
            }
            var cats = this.getSpecialtyCategoryMeta();
            for (var i = 0; i < cats.length; i++) {
                var c = cats[i];
                if (c.property.toLowerCase() === norm) {
                    return c.property;
                }
                if (Array.isArray(c.aliases)) {
                    for (var j = 0; j < c.aliases.length; j++) {
                        if (String(c.aliases[j]).toLowerCase() === norm) {
                            return c.property;
                        }
                    }
                }
            }
            return null;
        },

        fetchSpecialtyGenes: function() {
            var cats = this.getSpecialtyCategoryMeta();
            var byCategory = {};
            var catByProp = {};
            cats.forEach(function(c) {
                catByProp[c.property] = c;
                if (Array.isArray(c.aliases)) {
                    c.aliases.forEach(function(al) {
                        catByProp[al] = c;
                    });
                }
                byCategory[c.property] = {
                    meta: c,
                    nodes: {},
                    nodeIndices: [],
                    featureCount: 0,
                    sources: {}
                };
            });

            this.specialtyGeneData = {
                byCategory: byCategory,
                catByProp: catByProp,
                byNodeId: {},
                byPatricId: {},
                loaded: false
            };

            if (!window.GexfJS || !GexfJS.graph || !Array.isArray(GexfJS.graph.nodeList)) {
                this.specialtyGenesLoading = false;
                return;
            }

            var featureAttrIndex = GexfJS._node_attr_value ? GexfJS._node_attr_value["features"] : null;
            var patricToNodes = {};
            var genomeSet = {};

            if (this.graphSummary && this.graphSummary.contig_map) {
                Object.keys(this.graphSummary.contig_map).forEach(function(gid) {
                    if (gid && gid !== 'info') genomeSet[gid] = true;
                });
            }

            GexfJS.graph.nodeList.forEach(function(node, nIdx) {
                var fMap = node.featureMap || null;
                if (!fMap && featureAttrIndex !== null && typeof featureAttrIndex !== 'undefined' && node.attributes && node.attributes[featureAttrIndex]) {
                    try {
                        var rawJson = String(node.attributes[featureAttrIndex]).replace(/""/g, '"');
                        fMap = JSON.parse(rawJson);
                        node.featureMap = fMap;
                    } catch (e) {
                        fMap = null;
                    }
                }
                if (!fMap || typeof fMap !== 'object') return;
                Object.keys(fMap).forEach(function(gid) {
                    if (gid === 'info' || gid === 'md5' || gid === 'start' || gid === 'end') return;
                    genomeSet[gid] = true;
                    var cMap = fMap[gid];
                    if (!cMap || typeof cMap !== 'object') return;
                    Object.keys(cMap).forEach(function(cid) {
                        var feats = cMap[cid];
                        if (!Array.isArray(feats)) return;
                        feats.forEach(function(fid) {
                            var cleanFid = String(fid).replace(/"/g, '').trim();
                            if (!cleanFid) return;
                            if (!patricToNodes[cleanFid]) patricToNodes[cleanFid] = [];
                            if (patricToNodes[cleanFid].indexOf(nIdx) === -1) {
                                patricToNodes[cleanFid].push(nIdx);
                            }
                        });
                    });
                });
            });

            var genomeIds = Object.keys(genomeSet);
            if (genomeIds.length === 0) {
                this.specialtyGenesLoading = false;
                this.specialtyGeneData.loaded = true;
                return;
            }

            this.specialtyGenesLoading = true;
            var url = PathJoin(this.getDataAPI(), "sp_gene");
            var query = "in(genome_id,(" + genomeIds.slice(0, 1000).map(encodeURIComponent).join(",") + "))&select(patric_id,feature_id,genome_id,property,source,source_id,gene,product,evidence,classification,antibiotics)&limit(25000)";

            xhr.post(url, {
                headers: {
                    accept: "application/json",
                    "X-Requested-With": null,
                    Authorization: authHeader()
                },
                handleAs: "json",
                data: query
            }).then(lang.hitch(this, function(records) {
                var seenNodeFeat = {};
                var seenCatFeat = {};
                var seenPatricRec = {};
                (records || []).forEach(lang.hitch(this, function(rec) {
                    if (!rec || !rec.patric_id || !rec.property) return;
                    var fid = String(rec.patric_id).trim();
                    var prop = this.normalizeSpecialtyProperty(rec.property);
                    if (!prop || !byCategory[prop]) return;

                    var matchedNodeIndices = patricToNodes[fid];
                    if (!matchedNodeIndices || matchedNodeIndices.length === 0) return;

                    // Store canonical property on the record so all downstream badges/pills use the unified category
                    rec.raw_property = rec.property;
                    rec.property = prop;

                    var patricDedupKey = fid + '|' + prop + '|' + (rec.source || '') + '|' + (rec.source_id || '') + '|' + (rec.gene || '');
                    if (!seenPatricRec[patricDedupKey]) {
                        seenPatricRec[patricDedupKey] = true;
                        if (!this.specialtyGeneData.byPatricId[fid]) {
                            this.specialtyGeneData.byPatricId[fid] = [];
                        }
                        this.specialtyGeneData.byPatricId[fid].push(rec);
                    }

                    var catEntry = byCategory[prop];
                    var catFeatKey = prop + '|' + fid;
                    if (!seenCatFeat[catFeatKey]) {
                        seenCatFeat[catFeatKey] = true;
                        catEntry.featureCount++;
                    }
                    if (rec.source) {
                        catEntry.sources[rec.source] = (catEntry.sources[rec.source] || 0) + 1;
                    }

                    matchedNodeIndices.forEach(lang.hitch(this, function(nIdx) {
                        var nObj = GexfJS.graph.nodeList[nIdx];
                        if (!nObj) return;
                        var nid = String(nObj.id);
                        if (!catEntry.nodes[nid]) {
                            catEntry.nodes[nid] = [];
                            catEntry.nodeIndices.push(nIdx);
                        }
                        if (!this.specialtyGeneData.byNodeId[nid]) {
                            this.specialtyGeneData.byNodeId[nid] = {
                                nodeIndex: nIdx,
                                categories: {},
                                records: []
                            };
                        }
                        if (!this.specialtyGeneData.byNodeId[nid].categories[prop]) {
                            this.specialtyGeneData.byNodeId[nid].categories[prop] = [];
                        }
                        var dedupKey = prop + '|' + nid + '|' + fid + '|' + (rec.source || '');
                        if (!seenNodeFeat[dedupKey]) {
                            seenNodeFeat[dedupKey] = true;
                            catEntry.nodes[nid].push(rec);
                            this.specialtyGeneData.byNodeId[nid].categories[prop].push(rec);
                            this.specialtyGeneData.byNodeId[nid].records.push(rec);
                        }
                    }));
                }));

                this.specialtyGenesLoading = false;
                this.specialtyGeneData.loaded = true;
                this.rebuildSpecialtyNodeMarkers();

                var isSummaryView = Boolean(
                    window.GexfJS &&
                    GexfJS.params &&
                    GexfJS.params.currentNode === -1 &&
                    (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                );
                if (isSummaryView && this.itemDetailPanel && this.itemDetailPanel.customDisplayNode) {
                    this.showDefaultSummary();
                }
            }), lang.hitch(this, function(err) {
                console.error("Failed to fetch specialty genes from sp_gene:", err);
                this.specialtyGenesLoading = false;
                this.specialtyGeneData.loaded = true;
                if (this.itemDetailPanel && this.itemDetailPanel.customDisplayNode && this.itemDetailPanel.customDisplayNode.innerHTML.indexOf("Specialty Genes") !== -1) {
                    this.showDefaultSummary();
                }
            }));
        },

        buildSpecialtyLoci: function(markers) {
            if (!window.GexfJS || !GexfJS.graph || !markers) return [];
            var markedIds = Object.keys(markers);
            if (markedIds.length === 0) return [];

            var nodeList = GexfJS.graph.nodeList || [];
            var edgeList = GexfJS.graph.edgeList || [];
            var specData = this.specialtyGeneData || { byNodeId: {} };
            var catsMeta = this.getSpecialtyCategoryMeta();

            var nodeById = {};
            var nodeIdxById = {};
            var adjEdgesByNodeId = {};
            var contigToGenome = {};

            if (this.graphSummary && this.graphSummary.contig_map) {
                var cm = this.graphSummary.contig_map;
                Object.keys(cm).forEach(function(gid) {
                    if (gid === 'info') return;
                    (cm[gid] || []).forEach(function(cid) {
                        contigToGenome[cid] = gid;
                    });
                });
            }

            nodeList.forEach(function(n, idx) {
                if (!n) return;
                var sid = String(n.id);
                nodeById[sid] = n;
                nodeIdxById[sid] = idx;
                adjEdgesByNodeId[sid] = [];
                if (n.featureMap) {
                    Object.keys(n.featureMap).forEach(function(gid) {
                        if (gid === 'info' || gid === 'md5' || gid === 'start' || gid === 'end') return;
                        var cMap = n.featureMap[gid];
                        if (cMap && typeof cMap === 'object') {
                            Object.keys(cMap).forEach(function(cid) {
                                if (!contigToGenome[cid]) contigToGenome[cid] = gid;
                            });
                        }
                    });
                }
            });

            edgeList.forEach(function(e) {
                if (!e) return;
                var u = nodeList[e.source];
                var v = nodeList[e.target];
                if (!u || !v) return;
                var uid = String(u.id);
                var vid = String(v.id);
                if (adjEdgesByNodeId[uid]) adjEdgesByNodeId[uid].push({ neighborId: vid, edge: e });
                if (adjEdgesByNodeId[vid]) adjEdgesByNodeId[vid].push({ neighborId: uid, edge: e });
            });

            // Connected components among marked specialty nodes (cassettes / operons / islands)
            var visited = {};
            var rawComponents = [];
            markedIds.forEach(function(startId) {
                if (visited[startId] || !nodeById[startId]) return;
                var compIds = [];
                var q = [startId];
                visited[startId] = true;
                for (var qi = 0; qi < q.length; qi++) {
                    var cur = q[qi];
                    compIds.push(cur);
                    var inc = adjEdgesByNodeId[cur] || [];
                    for (var ii = 0; ii < inc.length; ii++) {
                        var nb = inc[ii].neighborId;
                        if (markers[nb] && !visited[nb]) {
                            visited[nb] = true;
                            q.push(nb);
                        }
                    }
                }
                rawComponents.push(compIds);
            });

            var loci = [];
            rawComponents.forEach(function(compIds) {
                var focalSet = {};
                compIds.forEach(function(id) { focalSet[id] = true; });
                var focalIds = compIds.slice().sort(function(a, b) {
                    var na = parseInt(a, 10), nb = parseInt(b, 10);
                    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
                    return String(a).localeCompare(String(b));
                });

                var anchorSet = {};
                var internalEdgeSet = {};
                var boundaryEdgeSet = {};
                focalIds.forEach(function(fid) {
                    (adjEdgesByNodeId[fid] || []).forEach(function(item) {
                        var nb = item.neighborId;
                        var eid = String(item.edge.id);
                        if (focalSet[nb]) {
                            internalEdgeSet[eid] = true;
                        } else {
                            anchorSet[nb] = true;
                            boundaryEdgeSet[eid] = true;
                        }
                    });
                });

                var anchorIds = Object.keys(anchorSet).sort(function(a, b) {
                    var na = parseInt(a, 10), nb = parseInt(b, 10);
                    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
                    return String(a).localeCompare(String(b));
                });

                // Direct reference/bypass edges connecting flanking anchors without entering the specialty cassette
                var referenceEdgeSet = {};
                anchorIds.forEach(function(aid) {
                    (adjEdgesByNodeId[aid] || []).forEach(function(item) {
                        if (anchorSet[item.neighborId]) {
                            referenceEdgeSet[String(item.edge.id)] = true;
                        }
                    });
                });

                var eventGenomesSet = {};
                var eventContigsSet = {};
                var refGenomesSet = {};
                var refContigsSet = {};
                var genomeCopies = {};

                focalIds.forEach(function(nid) {
                    var n = nodeById[nid];
                    if (!n) return;
                    if (n.genomes) Object.keys(n.genomes).forEach(function(g) { eventGenomesSet[g] = true; });
                    if (n.sequences) Object.keys(n.sequences).forEach(function(s) { eventContigsSet[s] = true; });
                    if (n.featureMap) {
                        Object.keys(n.featureMap).forEach(function(g) {
                            if (g === 'info' || g === 'md5' || g === 'start' || g === 'end') return;
                            eventGenomesSet[g] = true;
                            var cMap = n.featureMap[g];
                            var fTotal = 0;
                            if (cMap && typeof cMap === 'object') {
                                Object.keys(cMap).forEach(function(s) {
                                    eventContigsSet[s] = true;
                                    var arr = cMap[s];
                                    fTotal += Array.isArray(arr) ? arr.length : 1;
                                });
                            }
                            if (fTotal > (genomeCopies[g] || 0)) genomeCopies[g] = fTotal;
                        });
                    }
                });

                anchorIds.forEach(function(aid) {
                    var an = nodeById[aid];
                    if (!an) return;
                    if (an.genomes) {
                        Object.keys(an.genomes).forEach(function(g) {
                            if (!eventGenomesSet[g]) refGenomesSet[g] = true;
                        });
                    }
                    if (an.sequences) {
                        Object.keys(an.sequences).forEach(function(s) {
                            if (eventContigsSet[s] || refContigsSet[s]) return;
                            var g = contigToGenome[s];
                            if (g && eventGenomesSet[g] && !refGenomesSet[g]) {
                                eventContigsSet[s] = true;
                            } else {
                                refContigsSet[s] = true;
                            }
                        });
                    }
                });

                var allLocusGenomes = {};
                var allLocusContigs = {};
                Object.keys(eventGenomesSet).forEach(function(g) { allLocusGenomes[g] = true; });
                Object.keys(refGenomesSet).forEach(function(g) { allLocusGenomes[g] = true; });
                Object.keys(eventContigsSet).forEach(function(s) { allLocusContigs[s] = true; });
                Object.keys(refContigsSet).forEach(function(s) { allLocusContigs[s] = true; });

                // Aggregate active stacked specialty categories, sources, feature counts, and gene symbols in this locus
                var catSet = {};
                var srcSet = {};
                var featSet = {};
                var geneSymbols = [];

                focalIds.forEach(function(nid) {
                    var mInfo = markers[nid];
                    if (mInfo && Array.isArray(mInfo.categories)) {
                        mInfo.categories.forEach(function(c) { catSet[c] = true; });
                    }
                    var nSpec = specData.byNodeId && specData.byNodeId[nid];
                    if (nSpec && nSpec.categories) {
                        Object.keys(catSet).forEach(function(prop) {
                            var recs = nSpec.categories[prop] || [];
                            recs.forEach(function(r) {
                                if (r.source) srcSet[r.source] = true;
                                if (r.patric_id) featSet[r.patric_id] = true;
                                if (r.gene) {
                                    var gSym = String(r.gene).trim();
                                    if (gSym && geneSymbols.indexOf(gSym) === -1) geneSymbols.push(gSym);
                                }
                            });
                        });
                    }
                });

                var locCategories = [];
                var locTags = [];
                var locColors = [];
                catsMeta.forEach(function(cm) {
                    if (catSet[cm.property]) {
                        locCategories.push(cm.property);
                        locTags.push(cm.tag);
                        locColors.push(cm.color);
                    }
                });

                var namedLabels = [];
                var fallbackLabels = [];
                focalIds.forEach(function(nid) {
                    var n = nodeById[nid];
                    if (!n) return;
                    var lbl = String(n.label || n.id).trim();
                    if (lbl.toLowerCase().indexOf('hypothetical') === -1 && lbl.toLowerCase().indexOf('fig|') === -1) {
                        if (namedLabels.indexOf(lbl) === -1) namedLabels.push(lbl);
                    } else if (fallbackLabels.indexOf(lbl) === -1) {
                        fallbackLabels.push(lbl);
                    }
                });

                var titleCandidates = geneSymbols.length > 0 ? geneSymbols : (namedLabels.length > 0 ? namedLabels : fallbackLabels);
                var shortTitle = titleCandidates.slice(0, 3).map(function(l) {
                    return l.length > 24 ? l.substr(0, 22) + '...' : l;
                }).join(' / ');
                if (!shortTitle) shortTitle = 'Node ' + focalIds[0];

                var activeEdgeIds = Object.keys(internalEdgeSet);
                if (activeEdgeIds.length === 0) {
                    // For a single-gene specialty locus, include its immediate carrier edges to flanking context when focused
                    Object.keys(boundaryEdgeSet).forEach(function(beid) {
                        var be = GexfJS.graph.edgeLookup ? GexfJS.graph.edgeLookup[beid] : null;
                        if (!be) return;
                        var hasCarrier = false;
                        if (be.sequences && Object.keys(be.sequences).length > 0) {
                            Object.keys(be.sequences).forEach(function(s) {
                                if (eventContigsSet[s]) hasCarrier = true;
                            });
                        } else if (be.genomes) {
                            Object.keys(be.genomes).forEach(function(g) {
                                if (eventGenomesSet[g]) hasCarrier = true;
                            });
                        }
                        if (hasCarrier) activeEdgeIds.push(beid);
                    });
                }

                var evGenCount = Object.keys(eventGenomesSet).length;
                var totGenCount = Object.keys(allLocusGenomes).length;

                loci.push({
                    focalNodeIds: focalIds,
                    anchorNodeIds: anchorIds,
                    internalEdgeIds: Object.keys(internalEdgeSet),
                    activeEdgeIds: activeEdgeIds,
                    referenceEdgeIds: Object.keys(referenceEdgeSet),
                    eventGenomes: Object.keys(eventGenomesSet),
                    eventContigs: Object.keys(eventContigsSet),
                    refGenomes: Object.keys(refGenomesSet),
                    refContigs: Object.keys(refContigsSet),
                    allLocusContigs: allLocusContigs,
                    eventOnlyContigs: eventContigsSet,
                    genomeCopies: genomeCopies,
                    contigToGenome: contigToGenome,
                    eventRoleTitle: 'Specialty Gene Carriers',
                    refRoleTitle: 'Flanking Context (Non-Carriers)',
                    genomeCount: evGenCount || totGenCount,
                    totalLocusGenomes: totGenCount,
                    contigCount: Object.keys(eventContigsSet).length || Object.keys(allLocusContigs).length,
                    totalLocusContigs: Object.keys(allLocusContigs).length,
                    shortTitle: shortTitle,
                    categories: locCategories,
                    categoryTags: locTags,
                    categoryColors: locColors,
                    primaryColor: locColors[0] || '#d32f2f',
                    catBadge: locTags.join('/'),
                    sources: Object.keys(srcSet),
                    featureCount: Object.keys(featSet).length,
                    geneSymbols: geneSymbols,
                    nodeBadges: {},
                    remoteSites: [],
                    relatedParalogLoci: [],
                    nodeIdxById: nodeIdxById,
                    nodeById: nodeById
                });
            });

            // Sort loci: multi-gene cassettes / multi-category hits first, then carrier genome count
            loci.sort(function(a, b) {
                if (b.focalNodeIds.length !== a.focalNodeIds.length) return b.focalNodeIds.length - a.focalNodeIds.length;
                if (b.categories.length !== a.categories.length) return b.categories.length - a.categories.length;
                if (b.genomeCount !== a.genomeCount) return b.genomeCount - a.genomeCount;
                var ia = parseInt(a.focalNodeIds[0], 10), ib = parseInt(b.focalNodeIds[0], 10);
                if (!isNaN(ia) && !isNaN(ib) && ia !== ib) return ia - ib;
                return String(a.shortTitle).localeCompare(String(b.shortTitle));
            });

            loci.forEach(function(loc, idx) {
                loc.index = idx;
                var tagPart = loc.catBadge ? (' [' + loc.catBadge + ']') : '';
                loc.dropdownLabel = '#' + (idx + 1) + tagPart + ': ' + loc.shortTitle + ' (' + loc.focalNodeIds.length + (loc.focalNodeIds.length === 1 ? ' gene, ' : ' genes, ') + loc.genomeCount + ' gen)';
            });

            return loci;
        },

        getColocalizedPhenomenaForNodes: function(focalIds) {
            if (!focalIds || focalIds.length === 0) return [];
            var focalLookup = {};
            focalIds.forEach(function(nid) { focalLookup[String(nid)] = true; });
            var phenomList = [
                { type: 'superbubbles', label: 'Bounded Variable Locus', bg: '#e3f2fd', fg: '#1565c0', border: '#64b5f6' },
                { type: 'tandem_repeats', label: 'Local / Tandem CNV', bg: '#fff3e0', fg: '#e65100', border: '#ffb74d' },
                { type: 'fragmented_paralogs', label: 'Fragmented CNV', bg: '#fce4ec', fg: '#ad1457', border: '#f06292' },
                { type: 'remote_cnv', label: 'Remote CNV Cluster', bg: '#e1f5fe', fg: '#01579b', border: '#4fc3f7' },
                { type: 'rearrangements', label: 'Synteny Breakpoint', bg: '#ffebee', fg: '#c62828', border: '#e57373' },
                { type: 'rearrangement_junctions', label: 'Rearrangement Junction', bg: '#fbe9e7', fg: '#bf360c', border: '#ff8a65' },
                { type: 'translocation_bridges', label: 'Translocation Bridge', bg: '#e0f2f1', fg: '#00695c', border: '#4db6ac' },
                { type: 'inversions', label: 'Inverted Block', bg: '#ede7f6', fg: '#4527a0', border: '#9575cd' },
                { type: 'breaks', label: 'Scaffold / Repeat Break', bg: '#e8f5e9', fg: '#2e7d32', border: '#81c784' }
            ];
            var hits = [];
            var self = this;
            phenomList.forEach(function(pm) {
                var pData = self.getPhenomenonData(pm.type);
                var pLoci = (pData && pData.loci) ? pData.loci : [];
                pLoci.forEach(function(pLoc) {
                    var isFocalHit = (pLoc.focalNodeIds || []).some(function(id) { return Boolean(focalLookup[String(id)]); });
                    var isAnchorHit = !isFocalHit && (pLoc.anchorNodeIds || []).some(function(id) { return Boolean(focalLookup[String(id)]); });
                    if (isFocalHit || isAnchorHit) {
                        hits.push({
                            type: pm.type,
                            locusIndex: pLoc.index,
                            label: pm.label + ' #' + (pLoc.index + 1) + (isAnchorHit ? ' (Anchor)' : ''),
                            bg: pm.bg,
                            fg: pm.fg,
                            border: pm.border
                        });
                    }
                });
            });
            return hits;
        },

        rebuildSpecialtyNodeMarkers: function() {
            if (!window.GexfJS || !GexfJS.params) return;
            var activeCats = GexfJS.params.activeSpecialtyCategories || {};
            var activeKeys = Object.keys(activeCats).filter(function(k) { return Boolean(activeCats[k]); });
            var markers = {};

            // Snapshot previously focused specialty locus focal nodes so stacking/unstacking another category preserves the user's current locus if still present
            var prevLoci = GexfJS.params.specialtyLoci || [];
            var prevIdx = (typeof GexfJS.params.activeSpecialtyLocusIndex === 'number') ? GexfJS.params.activeSpecialtyLocusIndex : -1;
            var prevFocalIds = (prevIdx >= 0 && prevLoci[prevIdx]) ? prevLoci[prevIdx].focalNodeIds : null;

            if (activeKeys.length > 0 && this.specialtyGeneData && this.specialtyGeneData.byCategory) {
                var catsMeta = this.getSpecialtyCategoryMeta();
                var byNodeId = this.specialtyGeneData.byNodeId || {};
                catsMeta.forEach(lang.hitch(this, function(cMeta) {
                    var prop = cMeta.property;
                    if (!activeCats[prop]) return;
                    var catEntry = this.specialtyGeneData.byCategory[prop];
                    if (!catEntry || !catEntry.nodes) return;
                    Object.keys(catEntry.nodes).forEach(function(nid) {
                        if (!markers[nid]) {
                            markers[nid] = {
                                nodeIndex: (byNodeId[nid] && typeof byNodeId[nid].nodeIndex === 'number') ? byNodeId[nid].nodeIndex : undefined,
                                colors: [],
                                tags: [],
                                categories: [],
                                primaryColor: cMeta.color,
                                labelTag: ''
                            };
                        }
                        if (markers[nid].colors.indexOf(cMeta.color) === -1) {
                            markers[nid].colors.push(cMeta.color);
                        }
                        if (markers[nid].tags.indexOf(cMeta.tag) === -1) {
                            markers[nid].tags.push(cMeta.tag);
                        }
                        if (markers[nid].categories.indexOf(prop) === -1) {
                            markers[nid].categories.push(prop);
                        }
                    });
                }));

                Object.keys(markers).forEach(function(nid) {
                    markers[nid].primaryColor = markers[nid].colors[0] || '#d32f2f';
                    markers[nid].labelTag = markers[nid].tags.join('/');
                });
            }

            GexfJS.params.specialtyNodeMarkers = markers;
            var newLoci = (activeKeys.length > 0) ? this.buildSpecialtyLoci(markers) : [];
            GexfJS.params.specialtyLoci = newLoci;

            if (activeKeys.length === 0) {
                GexfJS.params.activeSpecialtyLocusIndex = -1;
                GexfJS.params.specialtySpotlightContigs = {};
                this.specialtyCardCollapsed = false;
            } else if (prevFocalIds && prevFocalIds.length > 0) {
                var matchedNewIdx = -1;
                var prevSet = {};
                prevFocalIds.forEach(function(id) { prevSet[id] = true; });
                for (var li = 0; li < newLoci.length; li++) {
                    if (newLoci[li].focalNodeIds.some(function(id) { return Boolean(prevSet[id]); })) {
                        matchedNewIdx = li;
                        break;
                    }
                }
                GexfJS.params.activeSpecialtyLocusIndex = matchedNewIdx;
                if (matchedNewIdx === -1) {
                    GexfJS.params.specialtySpotlightContigs = {};
                }
            } else {
                GexfJS.params.activeSpecialtyLocusIndex = -1;
            }

            if (GexfJS.oldParams) {
                delete GexfJS.oldParams.zoomLevel;
            }
        },

        showDefaultSummary: function() {
            if (!this.graphSummary || !this.itemDetailPanel || !this.itemDetailPanel.customDisplayNode) {
                // If no summary exists, default to clearing the panel
                this.itemDetailPanel.set('selection',[]);
                return;
            }

            var s = this.graphSummary;
            
            // Resolve edge attribute IDs for safe displayPath calls
            var genomeAttrId = 'genomes';
            var sequenceAttrId = 'sequences';
            if (window.GexfJS && GexfJS._edge_attr_value) {
                if (GexfJS._edge_attr_value['genomes']) genomeAttrId = GexfJS._edge_attr_value['genomes'];
                if (GexfJS._edge_attr_value['sequences']) sequenceAttrId = GexfJS._edge_attr_value['sequences'];
            }

            var html = '<div style="padding:10px;">';
            html += '<h3 style="margin-top:0;">Graph Summary</h3>';
            
            // Basic Statistics ("Total" counts)
            html += '<table style="width:100%; font-size:0.95em; margin-bottom:12px; border-collapse: collapse;">';
            html += '<tr style="border-bottom: 1px solid #eee;"><td><b>Total Genomes:</b></td><td style="text-align:right;">' + (s.total_genomes || 0) + '</td></tr>';
            html += '<tr style="border-bottom: 1px solid #eee;"><td><b>Total Contigs:</b></td><td style="text-align:right;">' + (s.total_contigs || 0) + '</td></tr>';
            html += '<tr style="border-bottom: 1px solid #eee;"><td><b>Total Features:</b></td><td style="text-align:right;">' + (s.total_features || 0) + '</td></tr>';
            html += '<tr style="border-bottom: 1px solid #eee;"><td><b>Total Nodes:</b></td><td style="text-align:right;">' + (s.total_nodes || 0) + '</td></tr>';
            html += '</table>';

            // =========================================================================
            // 1. COLLAPSIBLE: SPECIALTY GENES (BV-BRC sp_gene live overlay)
            // =========================================================================
            var specMetaList = this.getSpecialtyCategoryMeta();
            var specData = this.specialtyGeneData || { byCategory: {}, byNodeId: {}, loaded: false };
            var activeSpecCats = (window.GexfJS && GexfJS.params && GexfJS.params.activeSpecialtyCategories) ? GexfJS.params.activeSpecialtyCategories : {};
            var activeSpecKeys = specMetaList.map(function(m) { return m.property; }).filter(function(p) { return Boolean(activeSpecCats[p]); });
            var presentSpecKeys = specMetaList.map(function(m) { return m.property; }).filter(function(p) {
                var ce = specData.byCategory && specData.byCategory[p];
                return Boolean(ce && ce.nodes && Object.keys(ce.nodes).length > 0);
            });
            var specMarkers = (window.GexfJS && GexfJS.params && GexfJS.params.specialtyNodeMarkers) ? GexfJS.params.specialtyNodeMarkers : {};
            var markedNodeIds = Object.keys(specMarkers);
            var totalSpecNodes = specData.byNodeId ? Object.keys(specData.byNodeId).length : 0;
            var specOpenAttr = this.specialtySectionExpanded ? ' open' : '';
            var specSpinner = this.specialtyGenesLoading
                ? ' <span style="font-size:0.8em; color:#666; font-weight:normal; margin-left:4px;"><i class="fa fa-spinner fa-spin"></i> querying sp_gene...</span>'
                : '';
            var specActiveBadge = activeSpecKeys.length > 0
                ? ' <span style="display:inline-block; padding:1px 7px; font-size:0.78em; background:#d32f2f; color:#fff; border-radius:10px; margin-left:6px;" title="' + markedNodeIds.length + ' nodes currently marked across ' + activeSpecKeys.length + ' category(ies)">' + markedNodeIds.length + ' marked</span>'
                : (specData.loaded ? ' <span style="font-size:0.8em; font-weight:normal; color:#666; margin-left:4px;">(' + totalSpecNodes + ' nodes)</span>' : '');

            var specFadeHeaderOn = (window.GexfJS && GexfJS.params && GexfJS.params.specialtyFadeActive !== false);
            html += '<details' + specOpenAttr + ' ontoggle="window.onSpecialtyDetailsToggle(this.open)" style="margin-bottom:10px; border:1px solid #d5dfe8; border-radius:5px; background:#fff;">';
            html += '<summary style="cursor:pointer; font-weight:bold; font-size:0.95em; color:#1f3a52; background:#f2f6fa; padding:6px 8px; border-radius:4px; outline:none; display:flex; align-items:center; justify-content:space-between;">';
            html += '<span><i class="fa icon-tags" style="color:#d32f2f; margin-right:4px;"></i> Specialty Genes' + specSpinner + specActiveBadge + '</span>';
            if (activeSpecKeys.length > 0) {
                html += '<span style="display:inline-flex; align-items:center; gap:6px; margin-left:6px;">';
                html += '<a href="javascript:void(0)" onclick="window.toggleSpecialtyFade(' + (!specFadeHeaderOn) + ', event); return false;" style="font-size:0.78em; padding:1px 6px; border-radius:9px; font-weight:bold; text-decoration:none; ' + (specFadeHeaderOn ? 'background:#e8eef5; color:#334155; border:1px solid #cbd5e1;' : 'background:#fff; color:#64748b; border:1px dashed #cbd5e1;') + '" title="' + (specFadeHeaderOn ? 'Background masking ON (click to show full background colors alongside specialty markers)' : 'Background masking OFF (click to dim unmarked background nodes and edges)') + '">' + (specFadeHeaderOn ? 'Mask: On' : 'Mask: Off') + '</a>';
                html += '<a href="javascript:void(0)" onclick="window.clearSpecialtyMarkers(event); return false;" style="font-size:0.8em; color:#a94442; font-weight:bold; text-decoration:none;" title="Clear all specialty gene markers">Clear &#10006;</a>';
                html += '</span>';
            }
            html += '</summary>';
            html += '<div style="padding:6px 8px;">';
            html += '<div style="font-size:0.78em; color:#666; margin-bottom:6px; line-height:1.3; display:flex; align-items:flex-start; justify-content:space-between; gap:6px;">';
            html += '<span>Click multiple categories to stack <b>dotted outer rings + &#9670; beacons</b> simultaneously over Graph Annotations, Heatmaps &amp; Blocks:</span>';
            if (presentSpecKeys.length > 1) {
                var allPresentSelected = presentSpecKeys.every(function(p) { return Boolean(activeSpecCats[p]); });
                if (!allPresentSelected) {
                    html += '<a href="javascript:void(0)" onclick="window.selectAllPresentSpecialtyCategories(event); return false;" style="flex-shrink:0; font-weight:bold; color:#b71c1c; text-decoration:underline; white-space:nowrap;" title="Highlight and stack all ' + presentSpecKeys.length + ' specialty gene categories present in this graph">Stack All (' + presentSpecKeys.length + ')</a>';
                }
            }
            html += '</div>';

            specMetaList.forEach(function(cMeta) {
                var prop = cMeta.property;
                var catEntry = (specData.byCategory && specData.byCategory[prop]) ? specData.byCategory[prop] : { nodes: {}, featureCount: 0, sources: {} };
                var nodeCount = Object.keys(catEntry.nodes || {}).length;
                var featCount = catEntry.featureCount || 0;
                var srcKeys = Object.keys(catEntry.sources || {});
                var srcText = srcKeys.length > 0 ? (' | Sources: ' + srcKeys.join(', ')) : '';
                var isCatActive = Boolean(activeSpecCats[prop]);
                var canToggle = (nodeCount > 0 || isCatActive);
                var safePropJs = prop.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

                var rowStyle = isCatActive
                    ? ('padding:4px 6px; margin-bottom:3px; background:' + cMeta.bg + '; border:1px solid ' + cMeta.border + '; border-radius:5px; cursor:pointer;')
                    : ('padding:3px 6px; margin-bottom:2px; border-bottom:1px solid #f0f0f0;' + (canToggle ? ' cursor:pointer;' : ' opacity:0.75;'));
                var pillStyle = isCatActive
                    ? ('display:inline-block; min-width:28px; text-align:center; padding:1px 9px; background-color:' + cMeta.color + '; border:1px solid ' + cMeta.color + '; border-radius:12px; color:#fff; font-weight:bold; text-decoration:none; cursor:pointer; flex-shrink:0; margin-left:8px; font-size:0.88em;')
                    : (nodeCount > 0
                        ? 'display:inline-block; min-width:28px; text-align:center; padding:1px 9px; background-color:#eef5fa; border:1px solid #bce8f1; border-radius:12px; color:#31708f; font-weight:bold; text-decoration:none; box-shadow: 0 1px 2px rgba(0,0,0,0.05); cursor:pointer; flex-shrink:0; margin-left:8px; font-size:0.88em;'
                        : 'display:inline-block; min-width:28px; text-align:center; padding:1px 9px; background-color:#f5f5f5; border:1px solid #e0e0e0; border-radius:12px; color:#aaa; font-weight:normal; text-decoration:none; cursor:default; flex-shrink:0; margin-left:8px; font-size:0.88em;');
                var tooltip = nodeCount > 0
                    ? (cMeta.label + ': ' + nodeCount + ' gene family node(s), ' + featCount + ' feature(s)' + srcText + ' — Click to toggle (multiple categories stack together)')
                    : (cMeta.label + ': 0 matching features in this graph');
                var rowClickAttr = canToggle ? (' onclick="window.toggleSpecialtyCategory(\'' + safePropJs + '\', event); return false;"') : '';

                html += '<div style="' + rowStyle + '"' + rowClickAttr + ' title="' + tooltip.replace(/"/g, '&quot;') + '">';
                html += '<div style="display:flex; align-items:center; justify-content:space-between;">';
                html += '<div style="font-size:0.9em; display:flex; align-items:center; gap:5px; padding-right:4px;">';
                // Orthogonal visual swatch: dashed outer ring + diamond badge
                html += '<span style="display:inline-flex; align-items:center; justify-content:center; width:13px; height:13px; border:2px dashed ' + cMeta.color + '; border-radius:50%; position:relative; flex-shrink:0;" title="' + cMeta.desc.replace(/"/g, '&quot;') + '">';
                html += '<span style="position:absolute; top:-3px; right:-3px; width:5px; height:5px; background:' + cMeta.color + '; border:1px solid #fff; transform:rotate(45deg);"></span>';
                html += '</span>';
                html += '<b>' + cMeta.label + '</b>';
                html += '<span style="font-size:0.75em; padding:0px 4px; border-radius:3px; background:' + cMeta.bg + '; color:' + cMeta.color + '; border:1px solid ' + cMeta.border + '; font-weight:bold;">' + cMeta.tag + '</span>';
                html += '</div>';
                if (canToggle) {
                    html += '<span style="' + pillStyle + '">' + nodeCount + (isCatActive ? ' &#10003;' : '') + '</span>';
                } else {
                    html += '<span style="' + pillStyle + '">0</span>';
                }
                html += '</div>';
                if (isCatActive) {
                    html += '<div style="font-size:0.77em; color:#555; margin-top:2px; padding-left:18px;">' + featCount + ' annotated feature(s)' + srcText + '</div>';
                }
                html += '</div>';
            });

            // Collapsible In-Section Specialty Locus Explorer Browsing Card (disappears completely when 0 specialty categories are active)
            var activePhenom = (window.GexfJS && GexfJS.params) ? GexfJS.params.activePhenomenon : null;
            if (activeSpecKeys.length > 0) {
                var selfSpec = this;
                var specFadeOn = (window.GexfJS && GexfJS.params && GexfJS.params.specialtyFadeActive !== false);
                var specLoci = (window.GexfJS && GexfJS.params && Array.isArray(GexfJS.params.specialtyLoci)) ? GexfJS.params.specialtyLoci : [];
                var activeSpecLocusIdx = (window.GexfJS && GexfJS.params && typeof GexfJS.params.activeSpecialtyLocusIndex === 'number')
                    ? GexfJS.params.activeSpecialtyLocusIndex
                    : -1;
                var specFilterMode = (window.GexfJS && GexfJS.params && GexfJS.params.specialtyFilterMode) ? GexfJS.params.specialtyFilterMode : 'locus';
                var isCardCollapsed = Boolean(this.specialtyCardCollapsed);
                var activeSpecTags = specMetaList.filter(function(m) { return Boolean(activeSpecCats[m.property]); }).map(function(m) { return m.tag; });
                var stackedTagLabel = activeSpecTags.join(' + ');

                html += '<div style="margin-top:7px; padding:7px 8px; background:#fffafa; border:1px solid #f0b6bc; border-left:3px solid #d32f2f; border-radius:5px; font-size:0.83em; line-height:1.35; color:#333;">';

                // Card Header with Collapse / Expand button instead of Clear
                html += '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;' + (isCardCollapsed ? '' : ' margin-bottom:5px;') + '">';
                html += '<b style="color:#b71c1c;"><i class="fa icon-eye"></i> Viewing: ' + stackedTagLabel + ' <span style="font-weight:normal; color:#666;">(' + specLoci.length + (specLoci.length === 1 ? ' locus, ' : ' loci, ') + markedNodeIds.length + (markedNodeIds.length === 1 ? ' node' : ' nodes') + ')</span></b>';
                html += '<button type="button" onclick="window.toggleSpecialtyCardCollapse(event); return false;" style="padding:1px 8px; background:#fff; border:1px solid #e09ca3; border-radius:10px; color:#8e1d24; font-weight:bold; font-size:0.88em; cursor:pointer; flex-shrink:0;" title="' + (isCardCollapsed ? 'Expand Specialty Locus Explorer card' : 'Collapse browsing card while keeping Specialty Gene markers active on the graph') + '">' + (isCardCollapsed ? 'Expand &#9662;' : 'Collapse &#9652;') + '</button>';
                html += '</div>';

                // Compact quick controls strip (Mask background)
                html += '<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px; padding-top:' + (isCardCollapsed ? '4px' : '0px') + ';' + (isCardCollapsed ? '' : ' margin-bottom:6px;') + '">';
                html += '<label style="cursor:pointer; font-size:0.92em; color:#334155; font-weight:600; display:inline-flex; align-items:center; gap:4px; margin:0;" title="Fade/mask unmarked background nodes and edges so highlighted Specialty Genes stand out (works in both Global and Locus Explorer views)">';
                html += '<input type="checkbox" ' + (specFadeOn ? 'checked ' : '') + 'onchange="window.toggleSpecialtyFade(this.checked);" style="margin:0; cursor:pointer;"> Mask background';
                html += '</label>';
                html += '</div>';

                if (!isCardCollapsed) {
                    // Check intersection if a Graph Annotation phenomenon is ALSO active
                    if (activePhenom && window.GexfJS && GexfJS.params && GexfJS.params.phenomenonLoci) {
                        var phenomNodeUnion = {};
                        (GexfJS.params.phenomenonLoci || []).forEach(function(pl) {
                            (pl.focalNodeIds || []).forEach(function(id) { phenomNodeUnion[id] = true; });
                            (pl.anchorNodeIds || []).forEach(function(id) { phenomNodeUnion[id] = true; });
                        });
                        var overlapNodeIds = markedNodeIds.filter(function(nid) { return Boolean(phenomNodeUnion[nid]); });
                        var overlapLociCount = specLoci.filter(function(sl) {
                            return sl.focalNodeIds.some(function(id) { return Boolean(phenomNodeUnion[id]); });
                        }).length;
                        html += '<div style="margin-bottom:6px; padding:4px 6px; background:#f3e5f5; border:1px solid #ce93d8; border-radius:4px; color:#4a148c; font-size:0.92em;">';
                        html += '<b><i class="fa icon-random"></i> Co-localized with active Graph Annotation:</b> ' + overlapLociCount + ' of ' + specLoci.length + ' specialty ' + (specLoci.length === 1 ? 'locus' : 'loci') + ' (' + overlapNodeIds.length + ' nodes) overlap.';
                        html += '</div>';
                    }

                    // Visual Role Legend
                    html += '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:4px 6px; margin-bottom:6px; background:#fff; border:1px solid #f2cfd3; border-radius:4px; font-size:0.9em;">';
                    html += '<span style="display:inline-flex; align-items:center;" title="Outer dotted ring + diamond beacon marks Specialty Gene nodes without overwriting inner heatmap, block, or phenomenon fills"><span style="display:inline-block; width:10px; height:10px; border:2px dashed #d32f2f; border-radius:50%; margin-right:4px;"></span><b>Specialty Gene</b></span>';
                    html += '<span style="display:inline-flex; align-items:center;" title="1-hop flanking conserved neighbor genes when inspecting a single locus"><span style="display:inline-block; width:10px; height:10px; background:#ff7f00; border:2px solid #2e7d32; border-radius:50%; margin-right:4px;"></span><b>Flanking Anchor</b></span>';
                    html += '<span style="display:inline-flex; align-items:center;" title="Flanking context path in genomes lacking the specialty gene/cassette"><span style="display:inline-block; width:14px; border-top:3px solid #0288d1; margin-right:4px;"></span><b>Non-Carrier Ref</b></span>';
                    html += '</div>';

                    // Specialty Locus Stepper Bar
                    if (specLoci.length > 0) {
                        var specBtnStyle = 'padding:3px 7px; background:#fff; border:1px solid #e5989b; border-radius:4px; color:#8e1d24; font-weight:bold; cursor:pointer; font-size:0.92em; flex-shrink:0;';
                        html += '<div style="margin-bottom:4px; padding:5px; background:#fdecee; border:1px solid #f3c2c6; border-radius:4px;">';
                        html += '<div style="font-size:0.9em; font-weight:bold; color:#8e1d24; margin-bottom:3px; display:flex; justify-content:space-between;">';
                        html += '<span>Specialty Locus Explorer (' + specLoci.length + (specLoci.length === 1 ? ' discrete locus' : ' discrete loci') + ')</span>';
                        if (activeSpecLocusIdx >= 0) {
                            html += '<a href="javascript:void(0)" onclick="window.selectSpecialtyLocus(-1); return false;" style="font-weight:normal; color:#b71c1c; text-decoration:underline;" title="Zoom out to show all marked Specialty Gene loci at once">Show All</a>';
                        }
                        html += '</div>';
                        html += '<div style="display:flex; align-items:center; gap:4px;">';
                        html += '<button type="button" style="' + specBtnStyle + '" onclick="window.stepSpecialtyLocus(-1);" title="Step to previous specialty locus and auto-center">&#9664; Prev</button>';
                        html += '<select onchange="window.selectSpecialtyLocus(this.value);" style="flex-grow:1; min-width:0; padding:3px 4px; border:1px solid #e5989b; border-radius:4px; font-size:0.92em; background:#fff; color:#333;">';
                        html += '<option value="-1"' + (activeSpecLocusIdx === -1 ? ' selected' : '') + '>All ' + specLoci.length + ' Specialty Loci (Global View)</option>';
                        specLoci.forEach(function(sloc) {
                            var selAttr = (sloc.index === activeSpecLocusIdx) ? ' selected' : '';
                            var safeOpt = sloc.dropdownLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                            html += '<option value="' + sloc.index + '"' + selAttr + '>' + safeOpt + '</option>';
                        });
                        html += '</select>';
                        html += '<button type="button" style="' + specBtnStyle + '" onclick="window.stepSpecialtyLocus(1);" title="Step to next specialty locus and auto-center">Next &#9654;</button>';
                        html += '</div>';

                        // Focused Single Specialty Locus Anatomy Card
                        if (activeSpecLocusIdx >= 0 && specLoci[activeSpecLocusIdx]) {
                            var curSpecLoc = specLoci[activeSpecLocusIdx];
                            var specSpotContigs = (window.GexfJS && GexfJS.params && GexfJS.params.specialtySpotlightContigs) ? GexfJS.params.specialtySpotlightContigs : {};
                            var hasSpecSpot = Object.keys(specSpotContigs).length > 0;

                            html += '<div style="margin-top:6px; padding:6px; background:#fff; border:1px solid #f2cfd3; border-radius:4px;">';

                            // Stacked Category Badges & sp_gene Source Summary
                            html += '<div style="margin-bottom:5px; padding-bottom:4px; border-bottom:1px solid #f7e6e8; display:flex; align-items:center; flex-wrap:wrap; gap:4px;">';
                            specMetaList.forEach(function(sm) {
                                if (curSpecLoc.categories.indexOf(sm.property) !== -1) {
                                    html += '<span style="display:inline-block; padding:1px 6px; border-radius:8px; background:' + sm.bg + '; color:' + sm.color + '; border:1px solid ' + sm.border + '; font-weight:bold; font-size:0.86em;">&#9670; ' + sm.label + ' [' + sm.tag + ']</span>';
                                }
                            });
                            if (curSpecLoc.sources && curSpecLoc.sources.length > 0) {
                                html += '<span style="font-size:0.84em; color:#666;">Sources: <b>' + curSpecLoc.sources.join(', ') + '</b> (' + curSpecLoc.featureCount + ' feat)</span>';
                            }
                            html += '</div>';

                            // Co-localized Graph Annotation Jump Links (if this Specialty Locus overlaps any Synteny/Structural Phenomenon)
                            var colocHits = this.getColocalizedPhenomenaForNodes(curSpecLoc.focalNodeIds);
                            if (colocHits.length > 0) {
                                html += '<div style="margin-bottom:6px; padding:4px 6px; background:#faf5ff; border:1px solid #e1bee7; border-radius:4px;">';
                                html += '<div style="font-size:0.84em; font-weight:bold; color:#6a1b9a; margin-bottom:2px;">Co-localized Graph Annotations:</div>';
                                colocHits.slice(0, 6).forEach(function(ch) {
                                    html += '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'' + ch.type + '\', ' + ch.locusIndex + '); return false;" style="display:inline-block; margin:1px 3px 1px 0; padding:1px 6px; border-radius:9px; background:' + ch.bg + '; color:' + ch.fg + '; border:1px solid ' + ch.border + '; font-weight:bold; font-size:0.84em; text-decoration:none;" title="Switch Graph Annotation card to ' + ch.label + ' while keeping Specialty Gene markers active">' + ch.label + ' &#8599;</a>';
                                });
                                if (colocHits.length > 6) {
                                    html += '<span style="font-size:0.82em; color:#777;"> +' + (colocHits.length - 6) + ' more</span>';
                                }
                                html += '</div>';
                            }

                            // Dynamic Graph Canvas Filter Selector
                            html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; padding-bottom:4px; border-bottom:1px solid #f7e6e8;">';
                            html += '<span style="font-weight:bold; color:#8e1d24;" title="Controls which nodes and contigs remain visible on the main graph canvas while inspecting this specialty locus"><i class="fa icon-filter"></i> Canvas Filter:</span>';
                            html += '<select onchange="window.setSpecialtyFilterMode(this.value);" style="padding:2px 4px; border:1px solid #e5989b; border-radius:4px; font-size:0.9em; background:#fffafa; color:#333;">';
                            html += '<option value="locus"' + (specFilterMode === 'locus' ? ' selected' : '') + '>Locus Contigs (Carriers + Ref) [' + curSpecLoc.totalLocusContigs + ']</option>';
                            html += '<option value="event"' + (specFilterMode === 'event' ? ' selected' : '') + '>Carrier Contigs Only [' + curSpecLoc.eventContigs.length + ']</option>';
                            html += '<option value="subgraph"' + (specFilterMode === 'subgraph' ? ' selected' : '') + '>Locus Nodes Only (Specialty + Anchors)</option>';
                            html += '<option value="off"' + (specFilterMode === 'off' ? ' selected' : '') + '>Full Graph (No Filter)</option>';
                            html += '</select>';
                            html += '</div>';

                            // Relative Genome & Contig Comparison (Specialty Carriers vs. Non-Carrier Flanking Context)
                            var formatSpecGenomeList = function(gids, cids, isCarrier) {
                                if (gids.length === 0 && cids.length === 0) return '<span style="color:#888; font-style:italic;">None</span>';
                                var maxItems = 6;
                                var items = [];
                                var roleData = selfSpec.getRoleGenomeContigs(curSpecLoc, isCarrier, 'specialty');
                                var byGenome = roleData.byGenome;
                                var gKeys = roleData.gKeys;
                                gKeys.slice(0, maxItems).forEach(function(gid) {
                                    var gName = (selfSpec.genomeNameMap && selfSpec.genomeNameMap[gid]) ? selfSpec.genomeNameMap[gid] : gid;
                                    var shortG = gName.length > 26 ? gName.substr(0, 24) + '...' : gName;
                                    var safeShortG = shortG.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                    var roleKey = isCarrier ? 'event' : 'reference';
                                    var gContigs = byGenome[gid] || [];
                                    var allGSelected = gContigs.length > 0 && gContigs.every(function(c) { return Boolean(specSpotContigs[c]); });
                                    var anyGSelected = gContigs.some(function(c) { return Boolean(specSpotContigs[c]); });
                                    var safeContigCsv = gContigs.join(',').replace(/'/g, "&apos;");
                                    var gLinkStyle = allGSelected
                                        ? (isCarrier
                                            ? 'font-weight:bold; color:#8e1d24; background:#fdecee; padding:0px 4px; border-radius:4px; text-decoration:underline; cursor:pointer;'
                                            : 'font-weight:bold; color:#01579b; background:#b3e5fc; padding:0px 4px; border-radius:4px; text-decoration:underline; cursor:pointer;')
                                        : (anyGSelected
                                            ? (isCarrier ? 'font-weight:bold; color:#8e1d24; text-decoration:underline dotted; cursor:pointer;' : 'font-weight:bold; color:#01579b; text-decoration:underline dotted; cursor:pointer;')
                                            : 'color:#222; text-decoration:underline dotted #888; cursor:pointer;');
                                    var gTitle = (gName + (gContigs.length > 0 ? ' — Click to spotlight all ' + gContigs.length + ' contig(s) (Shift+Click to compare)' : '')).replace(/"/g, '&quot;');
                                    var gNameHtml = (gContigs.length > 0)
                                        ? '<a href="javascript:void(0)" onclick="window.toggleSpecialtyGenomeSpotlight(\'' + safeContigCsv + '\', \'' + roleKey + '\', event); return false;" style="' + gLinkStyle + '" title="' + gTitle + '">' + safeShortG + '</a>'
                                        : '<span title="' + gTitle + '">' + safeShortG + '</span>';

                                    var contigLinks = gContigs.slice(0, 3).map(function(cid) {
                                        var safeCid = cid.replace(/'/g, "&apos;");
                                        var isSelected = Boolean(specSpotContigs[cid]);
                                        var pillStyle;
                                        if (isSelected) {
                                            pillStyle = isCarrier
                                                ? 'display:inline-block; padding:0px 5px; background:#d32f2f; color:#fff; border:1px solid #8e1d24; border-radius:8px; font-weight:bold; text-decoration:none;'
                                                : 'display:inline-block; padding:0px 5px; background:#0288d1; color:#fff; border:1px solid #01579b; border-radius:8px; font-weight:bold; text-decoration:none;';
                                        } else {
                                            pillStyle = isCarrier
                                                ? 'display:inline-block; padding:0px 5px; background:#fff; color:#b71c1c; border:1px solid #ef9a9a; border-radius:8px; text-decoration:none;'
                                                : 'display:inline-block; padding:0px 5px; background:#fff; color:#01579b; border:1px solid #81d4fa; border-radius:8px; text-decoration:none;';
                                        }
                                        return '<a href="javascript:void(0)" onclick="window.toggleSpecialtyContigSpotlight(\'' + safeCid + '\', \'' + roleKey + '\', event); return false;" style="' + pillStyle + '" title="Click to highlight ' + safeCid + ' path &amp; direction in this locus (Shift+Click to compare multiple)">' + cid + (isSelected ? ' &#10003;' : '') + '</a>';
                                    }).join(' ');
                                    if (gContigs.length > 3) contigLinks += ' +' + (gContigs.length - 3);
                                    items.push('<div style="margin-bottom:3px;">&bull; ' + gNameHtml + (contigLinks ? ' ' + contigLinks : '') + '</div>');
                                });
                                if (gKeys.length > maxItems) {
                                    items.push('<div style="color:#777; font-style:italic;">+ ' + (gKeys.length - maxItems) + ' more genomes</div>');
                                }
                                return items.join('');
                            };

                            html += '<details open style="margin-bottom:6px; padding-bottom:6px; border-bottom:1px solid #f7e6e8; font-size:0.92em;">';
                            html += '<summary style="cursor:pointer; font-weight:bold; color:#333; outline:none; display:flex; justify-content:space-between; align-items:center;">';
                            html += '<span>Relative Genomes &amp; Contigs at Locus</span>';
                            if (hasSpecSpot) {
                                html += '<a href="javascript:void(0)" onclick="window.clearSpecialtyContigSpotlight(event); return false;" style="font-size:0.88em; color:#a94442; font-weight:bold; text-decoration:underline;" title="Reset contig spotlight and restore full locus view">Reset Spotlight</a>';
                            }
                            html += '</summary>';
                            html += '<div style="font-size:0.84em; color:#666; margin:2px 0 4px 0;">Click any <b>genome name</b> or <b>contig ID</b> to spotlight its path &amp; direction (Shift+Click to compare):</div>';
                            html += '<div style="margin-top:4px;">';
                            html += '<div style="margin-bottom:4px; padding:4px; background:#fff5f5; border-left:3px solid #d32f2f;"><b style="color:#b71c1c;">' + curSpecLoc.eventRoleTitle + ' (' + curSpecLoc.eventGenomes.length + ' gen, ' + curSpecLoc.eventContigs.length + ' seq):</b>' + formatSpecGenomeList(curSpecLoc.eventGenomes, curSpecLoc.eventContigs, true) + '</div>';
                            if (curSpecLoc.refGenomes.length > 0 || curSpecLoc.refContigs.length > 0) {
                                html += '<div style="padding:4px; background:#e1f5fe; border-left:3px solid #0288d1;"><b style="color:#01579b;">' + curSpecLoc.refRoleTitle + ' (' + curSpecLoc.refGenomes.length + ' gen, ' + curSpecLoc.refContigs.length + ' seq):</b>' + formatSpecGenomeList(curSpecLoc.refGenomes, curSpecLoc.refContigs, false) + '</div>';
                            }
                            html += '</div></details>';

                            var renderSpecNodeChips = function(nodeIds, isAnchor) {
                                var maxChips = 12;
                                var shown = nodeIds.slice(0, maxChips);
                                var chipHtml = '';
                                shown.forEach(function(nid) {
                                    var nObj = curSpecLoc.nodeById[nid];
                                    var nIdx = curSpecLoc.nodeIdxById[nid];
                                    if (!nObj || typeof nIdx === 'undefined') return;
                                    var rawLbl = String(nObj.label || nid);
                                    var shortLbl = rawLbl.length > 26 ? rawLbl.substr(0, 24) + '...' : rawLbl;
                                    var safeLbl = shortLbl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                    var gCount = (nObj.genomes) ? Object.keys(nObj.genomes).length : 0;
                                    var mInfo = specMarkers[nid];
                                    var cColor = (!isAnchor && mInfo && mInfo.primaryColor) ? mInfo.primaryColor : '#2e7d32';
                                    var cTag = (!isAnchor && mInfo && mInfo.labelTag) ? (' [' + mInfo.labelTag + ']') : '';
                                    var cStyle = isAnchor
                                        ? 'display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#e8f5e9; border:1px solid #2e7d32; border-radius:10px; color:#1b5e20; font-weight:bold; text-decoration:none; font-size:0.9em;'
                                        : ('display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#fff; border:1.5px solid ' + cColor + '; border-radius:10px; color:' + cColor + '; font-weight:bold; text-decoration:none; font-size:0.9em;');
                                    var fullTitle = ('Node #' + nid + cTag + ': ' + rawLbl + ' (' + gCount + ' genomes) — Click to inspect features').replace(/"/g, '&quot;');
                                    var prefixIcon = isAnchor ? '' : '&#9670; ';
                                    chipHtml += '<a href="javascript:void(0)" style="' + cStyle + '" onclick="window.inspectNodeFromLocus(' + nIdx + '); return false;" title="' + fullTitle + '">' + prefixIcon + '<span style="opacity:0.85;">#' + nid + '</span> ' + safeLbl + cTag + '</a>';
                                });
                                if (nodeIds.length > maxChips) {
                                    chipHtml += '<span style="font-size:0.85em; color:#777;"> +' + (nodeIds.length - maxChips) + ' more</span>';
                                }
                                return chipHtml;
                            };

                            html += '<div style="margin-bottom:4px;"><b>Specialty Genes (' + curSpecLoc.focalNodeIds.length + '):</b><br>' + renderSpecNodeChips(curSpecLoc.focalNodeIds, false) + '</div>';
                            if (curSpecLoc.anchorNodeIds.length > 0) {
                                html += '<div style="margin-bottom:2px;"><b style="color:#1b5e20;">Flanking Anchors (' + curSpecLoc.anchorNodeIds.length + '):</b><br>' + renderSpecNodeChips(curSpecLoc.anchorNodeIds, true) + '</div>';
                            }

                            html += '</div>';
                        } else {
                            // Global view quick-jump node chips across all active stacked specialty categories
                            if (markedNodeIds.length > 0 && window.GexfJS && GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) {
                                var maxGlobalChips = 12;
                                var sortedGlobalNids = markedNodeIds.slice().sort(function(a, b) {
                                    if (activePhenom && GexfJS.params && GexfJS.params.activeNodes) {
                                        var aIn = Boolean(GexfJS.params.activeNodes[a] || (GexfJS.params.anchorNodes && GexfJS.params.anchorNodes[a]));
                                        var bIn = Boolean(GexfJS.params.activeNodes[b] || (GexfJS.params.anchorNodes && GexfJS.params.anchorNodes[b]));
                                        if (aIn !== bIn) return aIn ? -1 : 1;
                                    }
                                    return parseInt(a, 10) - parseInt(b, 10);
                                });
                                html += '<div style="margin-top:5px;">';
                                sortedGlobalNids.slice(0, maxGlobalChips).forEach(function(nid) {
                                    var nEntry = specData.byNodeId && specData.byNodeId[nid];
                                    if (!nEntry || typeof nEntry.nodeIndex !== 'number') return;
                                    var nObj = GexfJS.graph.nodeList[nEntry.nodeIndex];
                                    if (!nObj) return;
                                    var mInfo = specMarkers[nid];
                                    var rawLbl = String(nObj.label || nid);
                                    var shortLbl = rawLbl.length > 22 ? rawLbl.substr(0, 20) + '...' : rawLbl;
                                    var safeLbl = shortLbl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                    var cColor = (mInfo && mInfo.primaryColor) ? mInfo.primaryColor : '#d32f2f';
                                    var cTag = (mInfo && mInfo.labelTag) ? mInfo.labelTag : '';
                                    var inActivePhenom = Boolean(activePhenom && GexfJS.params && ((GexfJS.params.activeNodes && GexfJS.params.activeNodes[nid]) || (GexfJS.params.anchorNodes && GexfJS.params.anchorNodes[nid])));
                                    var extraBorder = inActivePhenom ? 'box-shadow:0 0 0 2px #d500f9;' : '';
                                    var chipTitle = (rawLbl + ' [' + cTag + ']' + (inActivePhenom ? ' (Co-localized in active Graph Annotation!)' : '') + ' — Click to center & inspect node, or use Next/Prev above to step by locus').replace(/"/g, '&quot;');
                                    html += '<a href="javascript:void(0)" onclick="window.inspectNodeFromLocus(' + nEntry.nodeIndex + '); return false;" style="display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#fff; border:1.5px solid ' + cColor + '; ' + extraBorder + ' border-radius:10px; color:' + cColor + '; font-weight:bold; text-decoration:none; font-size:0.86em;" title="' + chipTitle + '">&#9670; ' + safeLbl + (cTag ? ' <span style="opacity:0.85;">[' + cTag + ']</span>' : '') + '</a>';
                                });
                                if (sortedGlobalNids.length > maxGlobalChips) {
                                    html += '<span style="font-size:0.84em; color:#777;"> +' + (sortedGlobalNids.length - maxGlobalChips) + ' more (use Stepper above)</span>';
                                }
                                html += '</div>';
                            }
                        }
                        html += '</div>';
                    }
                }
                html += '</div>';
            }
            html += '</div></details>';

            // =========================================================================
            // 2. COLLAPSIBLE: GRAPH ANNOTATIONS (Synteny & Structural Phenomena)
            // =========================================================================
            // Map the old/new summary counts safely
            var cnvClass = this.getCnvClassification();
            var countSuperbubbles = s.superbubbles || s.is_superbubble || 0;
            var countTandem = (typeof s.local_cnv !== 'undefined') ? s.local_cnv : (cnvClass.localClusterCount || s.copy_number_variants || s.tandem_repeats || s.cnv_clusters || 0);
            var countFragmented = (typeof s.remote_cnv !== 'undefined') ? (s.fragmented_cnv || 0) : cnvClass.fragClusterCount;
            var countRemoteCnv = (typeof s.remote_cnv !== 'undefined') ? s.remote_cnv : cnvClass.remoteClusterCount;
            var countAltPaths = s.alternative_paths || s.alt_paths || 0;
            var unifiedBoundedLoci = this.getPhenomenonData('superbubbles').loci.length;
            var countBoundedVariableLoci = unifiedBoundedLoci > 0 ? unifiedBoundedLoci : (countSuperbubbles + countAltPaths);
            var countRearrangements = (typeof s.rearrangement_junctions !== 'undefined')
                ? (s.structural_rearrangements || 0)
                : this.getPhenomenonData('rearrangements').loci.length;
            var countRearrangementJunctions = (typeof s.rearrangement_junctions !== 'undefined')
                ? s.rearrangement_junctions
                : Object.keys(this.getPhenomenonData('rearrangement_junctions').rawEdges || {}).length;
            var unifiedTransBridgeLoci = this.getPhenomenonData('translocation_bridges').loci.length;
            var countTranslocationBridges = unifiedTransBridgeLoci > 0
                ? unifiedTransBridgeLoci
                : (s.translocation_bridges || 0);
            var countInversions = s.inverted_blocks || s.inversions || 0;
            var countBreaks = s.assembly_breaks || s.scaffolds || 0;

            var phenomenaMeta = {
                'superbubbles': {
                    label: 'Bounded Variable Loci',
                    graphTerm: 'Superbubbles & Local Indels / Islands',
                    subtitle: 'Allelic swaps, cassettes, local genomic islands & indels between collinear anchors',
                    count: countBoundedVariableLoci,
                    nodesDesc: 'Conserved collinear boundary anchors and interior allelic, cassette, or island gene families',
                    edgesDesc: 'Alternative allelic paths, local island insertions, and indel bypass edges',
                    tsvReport: '*_superbubbles.tsv, *_structural_variants.tsv'
                },
                'alt_paths': {
                    label: 'Accessory Islands & Indels',
                    graphTerm: 'Alt Paths',
                    subtitle: 'Local genomic islands, prophages & HGT insertions between collinear anchors',
                    count: countAltPaths,
                    nodesDesc: 'Inserted accessory island genes and collinear flanking backbone anchors',
                    edgesDesc: 'Internal island edges and entry/exit insertion junctions',
                    tsvReport: '*_structural_variants.tsv'
                },
                'tandem_repeats': {
                    label: 'Local / Tandem CNVs',
                    graphTerm: 'Repeat Loops',
                    subtitle: 'Tandem gene duplications & local paralogous copy-number expansions',
                    count: countTandem,
                    nodesDesc: 'Multi-copy paralogous gene nodes within local CNV clusters',
                    edgesDesc: 'Local repeat routing detours and tandem copy transitions',
                    tsvReport: '*_structural_variants.tsv'
                },
                'fragmented_paralogs': {
                    label: 'Fragmented Localized Repeats',
                    graphTerm: 'Fragmented CNV',
                    subtitle: 'Localized repeats contiguous in reference contigs but split across contigs in fragmented assemblies',
                    count: countFragmented,
                    nodesDesc: 'Localized repeat alternate nodes split across multiple contigs',
                    edgesDesc: 'Repeat fragmentation junctions connecting split repeat copies',
                    tsvReport: '*_mobilized_gene_families.tsv'
                },
                'remote_cnv': {
                    label: 'Remote CNV Clusters',
                    graphTerm: 'Segmental Paralogs',
                    subtitle: 'Multi-gene paralogous operons, segmental duplications & dispersed repeat cassettes at distant loci',
                    count: countRemoteCnv,
                    nodesDesc: 'Multi-gene repeat clusters resolved into two or more spatially separate chromosomal loci',
                    edgesDesc: 'Internal cassette edges and flanking chromosomal connections at each paralogous locus',
                    tsvReport: '*_mobilized_gene_families.tsv'
                },
                'rearrangements': {
                    label: 'Synteny Breakpoints',
                    graphTerm: 'Anchor Collisions',
                    subtitle: 'Conserved multi-gene anchor nodes where cross-contig TFS signals collide',
                    count: countRearrangements,
                    nodesDesc: 'Anchor-collision synteny breakpoint nodes (c1_conflict)',
                    edgesDesc: 'Incident breakpoint junction edges connecting divergent genomic contexts',
                    tsvReport: '*_structural_variants.tsv'
                },
                'rearrangement_junctions': {
                    label: 'Rearrangement Junctions',
                    graphTerm: 'Jump Edges',
                    subtitle: 'Direct non-bubble transition edges across inversion or translocation boundaries',
                    count: countRearrangementJunctions,
                    nodesDesc: 'Conserved boundary genes joined directly across a rearrangement seam',
                    edgesDesc: 'Direct intra-contig and inter-contig rearrangement jump edges',
                    tsvReport: '*_structural_variants.tsv'
                },
                'translocation_bridges': {
                    label: 'Translocation & Replicon Bridges',
                    graphTerm: 'Cross-Locus Bridges',
                    subtitle: 'Multi-gene paths welding together separate replicons or distant chromosomal loci',
                    count: countTranslocationBridges,
                    nodesDesc: 'Bridge-specific genes and flanking anchors on the bridged replicons/loci',
                    edgesDesc: 'Internal bridge path edges and entry/exit bridge junctions',
                    tsvReport: '*_structural_variants.tsv'
                },
                'inversions': {
                    label: 'Inverted Syntenic Blocks',
                    graphTerm: 'Inversions',
                    subtitle: 'Contiguous gene blocks reversed in orientation relative to consensus',
                    count: countInversions,
                    nodesDesc: 'Gene families belonging to reverse-complement syntenic segments',
                    edgesDesc: 'Edges traversed in inverted orientation by subset of genomes',
                    tsvReport: '*_structural_variants.tsv'
                },
                'breaks': {
                    label: 'Repeat Breaks & Scaffolds',
                    graphTerm: 'Scaffold Bridges',
                    subtitle: 'Contig ends shattered at repeats with reference-guided scaffold paths',
                    count: countBreaks,
                    nodesDesc: 'Contig terminal repeat nodes and candidate scaffold bridge nodes',
                    edgesDesc: 'Inferred syntenic scaffold paths bridging fragmented contigs',
                    tsvReport: '*_scaffold_recommendations.tsv'
                }
            };

            var categories = [
                { title: '1. Accessory & Allelic Variation', keys: ['superbubbles'] },
                { title: '2. Repeats & Paralog Expansion', keys: ['tandem_repeats', 'fragmented_paralogs', 'remote_cnv'] },
                { title: '3. Chromosomal Architecture', keys: ['rearrangements', 'rearrangement_junctions', 'translocation_bridges', 'inversions'] },
                { title: '4. Assembly & Scaffolding', keys: ['breaks'] }
            ];

            var graphAnnotOpenAttr = this.graphAnnotationsExpanded ? ' open' : '';
            var activePhenomBadge = (activePhenom && phenomenaMeta[activePhenom])
                ? ' <span style="display:inline-block; padding:1px 7px; font-size:0.78em; background:#9c27b0; color:#fff; border-radius:10px; margin-left:6px;">' + phenomenaMeta[activePhenom].label + '</span>'
                : '';

            html += '<details' + graphAnnotOpenAttr + ' ontoggle="window.onGraphAnnotationsDetailsToggle(this.open)" style="margin-bottom:14px; border:1px solid #d5dfe8; border-radius:5px; background:#fff;">';
            html += '<summary style="cursor:pointer; font-weight:bold; font-size:0.95em; color:#1f3a52; background:#f2f6fa; padding:6px 8px; border-radius:4px; outline:none; display:flex; align-items:center; justify-content:space-between;">';
            html += '<span><i class="fa icon-sitemap" style="color:#6a1b9a; margin-right:4px;"></i> Graph Annotations' + activePhenomBadge + '</span>';
            if (activePhenom) {
                html += '<a href="javascript:void(0)" onclick="window.clearActivePhenomenon(event); return false;" style="font-size:0.8em; color:#a94442; font-weight:bold; text-decoration:none; margin-left:6px;" title="Clear active Graph Annotation">Clear &#10006;</a>';
            }
            html += '</summary>';
            html += '<div style="padding:6px 8px;">';

            // Collapsible Biological Phenomena Guide inside Graph Annotations
            var guideOpenAttr = this.guideExpanded ? ' open' : '';
            html += '<details' + guideOpenAttr + ' ontoggle="window.onGuideDetailsToggle(this.open)" style="margin-bottom:8px; font-size:0.84em; background:#f4f8fb; border:1px solid #d9e8f5; border-radius:4px; padding:6px 8px;">';
            html += '<summary style="cursor:pointer; font-weight:bold; color:#2b5c8f; outline:none;"><i class="fa icon-info-circle"></i> Guide to Biological Phenomena</summary>';
            html += '<div style="margin-top:6px; line-height:1.38; color:#444;">';
            html += '<div style="margin-bottom:5px;"><b>1. Accessory &amp; Allelic Variation:</b><br>&bull; <i>Bounded Variable Loci (Superbubbles &amp; Local Islands/Indels):</i> Cleanly bounded multi-allelic replacements, metabolic cassettes, strain-specific genomic islands, prophages, or local indels flanked by conserved collinear anchor genes on the same replicon.</div>';
            html += '<div style="margin-bottom:5px;"><b>2. Repeats &amp; Paralog Expansion:</b><br>&bull; <i>Local / Tandem CNVs:</i> Co-localized tandem gene duplications and local paralogous copy-number expansions.<br>&bull; <i>Fragmented Localized Repeats (Fragmented CNV):</i> Localized repeats that are contiguous on reference contigs but split across multiple contigs in incomplete or misassembled genomes.<br>&bull; <i>Remote CNV Clusters (Segmental Paralogs):</i> Multi-gene (&ge;<i>k</i>) paralogous operons, segmental duplications, or mobile cassettes present at two or more spatially disconnected chromosomal loci.</div>';
            html += '<div style="margin-bottom:5px;"><b>3. Chromosomal Architecture:</b><br>&bull; <i>Synteny Breakpoints (Anchor Collisions):</i> Conserved multi-gene anchor sequences where TFS homology signals from different contigs/loci collide.<br>&bull; <i>Rearrangement Junctions (Jump Edges):</i> Direct non-bubble transition edges jumping across inversion or translocation boundaries without intervening bridge genes.<br>&bull; <i>Translocation &amp; Replicon Bridges:</i> Multi-gene bridge paths connecting flanking anchors that reside on different replicons/contigs or distant chromosomal loci in reference genomes.<br>&bull; <i>Inverted Syntenic Blocks:</i> Contiguous gene chains reversed in orientation relative to the polarity-normalized contig walk.</div>';
            html += '<div><b>4. Assembly &amp; Scaffolding:</b><br>&bull; <i>Repeat Breaks &amp; Scaffolds:</i> Contig ends shattered inside shared repetitive elements paired with candidate reference-guided scaffold bridges.</div>';
            html += '</div></details>';

            html += '<div style="margin-bottom:8px;">';
            categories.forEach(function(cat) {
                html += '<div style="font-size:0.76em; font-weight:bold; text-transform:uppercase; letter-spacing:0.4px; color:#5a738e; background:#eef4f9; padding:3px 6px; border-left:3px solid #31708f; margin:8px 0 4px 0;">' + cat.title + '</div>';
                cat.keys.forEach(function(key) {
                    var item = phenomenaMeta[key];
                    var isActive = (activePhenom === key);
                    var rowStyle = isActive
                        ? 'padding:5px 6px; margin-bottom:4px; background:#fdf0ff; border:1px solid #d580ff; border-radius:5px;'
                        : 'padding:3px 6px; margin-bottom:2px; border-bottom:1px solid #f0f0f0;';
                    var pillStyle = isActive
                        ? 'display:inline-block; min-width:28px; text-align:center; padding:2px 10px; background-color:#9c27b0; border:1px solid #7b1fa2; border-radius:12px; color:#fff; font-weight:bold; text-decoration:none; cursor:pointer; flex-shrink:0; margin-left:8px;'
                        : 'display:inline-block; min-width:28px; text-align:center; padding:2px 10px; background-color:#eef5fa; border:1px solid #bce8f1; border-radius:12px; color:#31708f; font-weight:bold; text-decoration:none; box-shadow: 0 1px 2px rgba(0,0,0,0.05); cursor:pointer; flex-shrink:0; margin-left:8px;';

                    html += '<div style="' + rowStyle + '">';
                    html += '<div style="display:flex; align-items:center; justify-content:space-between;">';
                    html += '<div style="font-size:0.92em; padding-right:4px;"><b>' + item.label + '</b></div>';
                    html += '<a href="javascript:void(0)" style="' + pillStyle + '" onclick="window.highlightSpecial(\'' + key + '\'); return false;" title="' + (isActive ? 'Click to clear highlight' : 'Highlight ' + item.label + ' in graph') + '">' + item.count + '</a>';
                    html += '</div>';
                    if (isActive) {
                        html += '<div style="font-size:0.82em; color:#555; margin-top:2px;">(' + item.graphTerm + ')</div>';
                        html += '<div style="font-size:0.78em; color:#666; line-height:1.25; margin-top:1px;">' + item.subtitle + '</div>';
                    }
                    html += '</div>';
                });
            });
            html += '</div>';

            // Active Phenomenon "What You're Seeing" Callout Banner + Locus Stepper
            if (activePhenom && phenomenaMeta[activePhenom]) {
                var activeMeta = phenomenaMeta[activePhenom];
                var loci = (window.GexfJS && GexfJS.params && GexfJS.params.phenomenonLoci) ? GexfJS.params.phenomenonLoci : [];
                var activeLocusIdx = (window.GexfJS && GexfJS.params && typeof GexfJS.params.activeLocusIndex === 'number') ? GexfJS.params.activeLocusIndex : -1;
                var filterMode = (window.GexfJS && GexfJS.params && (GexfJS.params.phenomFilterMode || GexfJS.params.locusFilterMode))
                    ? (GexfJS.params.phenomFilterMode || GexfJS.params.locusFilterMode)
                    : 'locus';
                var hasDashed = (activePhenom === 'breaks' || activePhenom === 'rearrangements' || activePhenom === 'rearrangement_junctions' || activePhenom === 'translocation_bridges' || activePhenom === 'inversions');
                var self = this;

                html += '<div style="margin-bottom:6px; padding:8px; background:#fcf4ff; border:1px solid #d580ff; border-radius:5px; font-size:0.83em; line-height:1.35; color:#333;">';
                html += '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">';
                html += '<b style="color:#6a1b9a;"><i class="fa icon-eye"></i> Viewing: ' + activeMeta.label + '</b>';
                html += '<a href="javascript:void(0)" onclick="window.clearActivePhenomenon(event); return false;" style="color:#a94442; font-weight:bold; text-decoration:none; font-size:0.9em;" title="Clear active phenomenon highlight">Clear &#10006;</a>';
                html += '</div>';

                // Visual Role Legend (3 Distinct Roles: Focal Event [Magenta], Reference Path [Ocean Blue], Flanking Anchor [Emerald Ring])
                html += '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:4px 6px; margin-bottom:6px; background:#fff; border:1px solid #ead1f5; border-radius:4px; font-size:0.9em;">';
                html += '<span style="display:inline-flex; align-items:center;" title="' + activeMeta.nodesDesc + '"><span style="display:inline-block; width:10px; height:10px; background:#d500f9; border:2px solid #6a1b9a; border-radius:50%; margin-right:4px;"></span><b>Event / Variant</b></span>';
                html += '<span style="display:inline-flex; align-items:center;" title="1-hop conserved core anchor boundary genes (Emerald outer ring)"><span style="display:inline-block; width:10px; height:10px; background:#ff7f00; border:2px solid #2e7d32; border-radius:50%; margin-right:4px;"></span><b>Flanking Anchor</b></span>';
                html += '<span style="display:inline-flex; align-items:center;" title="Reference / Consensus orientation or backbone path"><span style="display:inline-block; width:14px; border-top:3px solid #0288d1; margin-right:4px;"></span><b>Ref / Consensus</b></span>';
                if (hasDashed) {
                    html += '<span style="display:inline-flex; align-items:center;" title="Dashed edges indicate scaffold bridges or inter-block breakpoint junctions"><span style="display:inline-block; width:14px; border-top:2px dashed #d500f9; margin-right:4px;"></span><b>Junction</b></span>';
                }
                html += '</div>';

                // Locus Stepper Bar
                if (loci.length > 0) {
                    var btnStyle = 'padding:3px 7px; background:#fff; border:1px solid #b388ff; border-radius:4px; color:#4a148c; font-weight:bold; cursor:pointer; font-size:0.92em; flex-shrink:0;';
                    html += '<div style="margin-bottom:6px; padding:5px; background:#f3e5f5; border:1px solid #ce93d8; border-radius:4px;">';
                    html += '<div style="font-size:0.9em; font-weight:bold; color:#4a148c; margin-bottom:3px; display:flex; justify-content:space-between;">';
                    html += '<span>Locus Explorer (' + loci.length + (loci.length === 1 ? ' discrete locus' : ' discrete loci') + ')</span>';
                    if (activeLocusIdx >= 0) {
                        html += '<a href="javascript:void(0)" onclick="window.selectPhenomenonLocus(-1); return false;" style="font-weight:normal; color:#6a1b9a; text-decoration:underline;" title="Zoom out to show all loci at once">Show All</a>';
                    }
                    html += '</div>';
                    html += '<div style="display:flex; align-items:center; gap:4px;">';
                    html += '<button type="button" style="' + btnStyle + '" onclick="window.stepPhenomenonLocus(-1);" title="Step to previous locus and auto-center">&#9664; Prev</button>';
                    html += '<select onchange="window.selectPhenomenonLocus(this.value);" style="flex-grow:1; min-width:0; padding:3px 4px; border:1px solid #b388ff; border-radius:4px; font-size:0.92em; background:#fff; color:#333;">';
                    html += '<option value="-1"' + (activeLocusIdx === -1 ? ' selected' : '') + '>All ' + loci.length + ' Loci (Global View)</option>';
                    loci.forEach(function(loc) {
                        var sel = (loc.index === activeLocusIdx) ? ' selected' : '';
                        var safeOpt = loc.dropdownLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        html += '<option value="' + loc.index + '"' + sel + '>' + safeOpt + '</option>';
                    });
                    html += '</select>';
                    html += '<button type="button" style="' + btnStyle + '" onclick="window.stepPhenomenonLocus(1);" title="Step to next locus and auto-center">Next &#9654;</button>';
                    html += '</div>';

                    // Focused Single-Locus Anatomy Card + Dynamic Contig Filter + Relative Genomes/Contigs
                    if (activeLocusIdx >= 0 && loci[activeLocusIdx]) {
                        var curLoc = loci[activeLocusIdx];
                        var spotContigs = (window.GexfJS && GexfJS.params && GexfJS.params.locusSpotlightContigs) ? GexfJS.params.locusSpotlightContigs : {};
                        var hasSpot = Object.keys(spotContigs).length > 0;
                        html += '<div style="margin-top:6px; padding:6px; background:#fff; border:1px solid #e1bee7; border-radius:4px;">';

                        // Compact collapsible Backend Annotation ID Reference Bar (minimized by default, click to expand full TSV/attribute details)
                        if (curLoc.backendIdSummary) {
                            var safeBackId = String(curLoc.backendIdSummary).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                            var shortBackLabel = curLoc.backendIdBadge
                                ? String(curLoc.backendIdBadge)
                                : String(curLoc.backendIdSummary).replace(/\s*\(.*$/, '');
                            if (shortBackLabel.length > 34) shortBackLabel = shortBackLabel.substr(0, 32) + '...';
                            var safeShortBack = shortBackLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                            html += '<details style="margin-bottom:4px; padding:1px 6px; background:#f8f1fb; border:1px solid #d1b3e0; border-radius:3px; font-size:0.84em; line-height:1.35; color:#4a148c;">';
                            html += '<summary style="cursor:pointer; outline:none; display:flex; align-items:center; justify-content:space-between; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="Click to expand full backend attribute &amp; TSV report reference">';
                            html += '<span><b>Backend ID:</b> <code style="color:#311b92; font-weight:bold;">' + safeShortBack + '</code></span>';
                            html += '<span style="font-size:0.86em; color:#7b1fa2; margin-left:6px; flex-shrink:0;">[expand &#9662;]</span>';
                            html += '</summary>';
                            html += '<div style="margin-top:2px; padding-top:2px; border-top:1px dashed #d1b3e0; white-space:normal; word-break:break-word;"><code style="color:#311b92; font-weight:bold;">' + safeBackId + '</code></div>';
                            html += '</details>';
                        }

                        // Dynamic Graph Canvas Filter Selector
                        html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; padding-bottom:4px; border-bottom:1px solid #f0e6f5;">';
                        html += '<span style="font-weight:bold; color:#4a148c;" title="Controls which nodes and contigs remain visible on the main graph canvas while inspecting this locus"><i class="fa icon-filter"></i> Canvas Filter:</span>';
                        html += '<select onchange="window.setLocusFilterMode(this.value);" style="padding:2px 4px; border:1px solid #ce93d8; border-radius:4px; font-size:0.9em; background:#fcf4ff; color:#333;">';
                        html += '<option value="locus"' + (filterMode === 'locus' ? ' selected' : '') + '>Locus Contigs (Event + Ref) [' + curLoc.totalLocusContigs + ']</option>';
                        html += '<option value="event"' + (filterMode === 'event' ? ' selected' : '') + '>Event Contigs Only [' + curLoc.eventContigs.length + ']</option>';
                        html += '<option value="subgraph"' + (filterMode === 'subgraph' ? ' selected' : '') + '>Locus Nodes Only (Focal + Anchors)</option>';
                        html += '<option value="off"' + (filterMode === 'off' ? ' selected' : '') + '>Full Graph (No Filter)</option>';
                        html += '</select>';
                        html += '</div>';

                        // Relative Genome & Contig Comparison (Event Carriers vs. Flanking / Backbone Reference)
                        var formatGenomeList = function(gids, cids, isEvent) {
                            if (gids.length === 0 && cids.length === 0) return '<span style="color:#888; font-style:italic;">None</span>';
                            var maxItems = 6;
                            var items = [];
                            var roleData = self.getRoleGenomeContigs(curLoc, isEvent, activePhenom);
                            var byGenome = roleData.byGenome;
                            var gKeys = roleData.gKeys;
                            gKeys.slice(0, maxItems).forEach(function(gid) {
                                var gName = (self.genomeNameMap && self.genomeNameMap[gid]) ? self.genomeNameMap[gid] : gid;
                                var shortG = gName.length > 26 ? gName.substr(0, 24) + '...' : gName;
                                var safeShortG = shortG.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                var copies = curLoc.genomeCopies[gid] || 0;
                                var copyBadge = (copies > 1 && (activePhenom === 'tandem_repeats' || activePhenom === 'fragmented_paralogs' || activePhenom === 'remote_cnv'))
                                    ? ' <span style="color:#6a1b9a; font-weight:bold;">[' + copies + 'x]</span>'
                                    : '';
                                var roleKey = isEvent ? 'event' : 'reference';
                                var gContigs = byGenome[gid] || [];
                                var allGSelected = gContigs.length > 0 && gContigs.every(function(c) { return Boolean(spotContigs[c]); });
                                var anyGSelected = gContigs.some(function(c) { return Boolean(spotContigs[c]); });
                                var safeContigCsv = gContigs.join(',').replace(/'/g, "&apos;");
                                var gLinkStyle = allGSelected
                                    ? (isEvent
                                        ? 'font-weight:bold; color:#6a1b9a; background:#f3e5f5; padding:0px 4px; border-radius:4px; text-decoration:underline; cursor:pointer;'
                                        : 'font-weight:bold; color:#01579b; background:#b3e5fc; padding:0px 4px; border-radius:4px; text-decoration:underline; cursor:pointer;')
                                    : (anyGSelected
                                        ? (isEvent ? 'font-weight:bold; color:#6a1b9a; text-decoration:underline dotted; cursor:pointer;' : 'font-weight:bold; color:#01579b; text-decoration:underline dotted; cursor:pointer;')
                                        : 'color:#222; text-decoration:underline dotted #888; cursor:pointer;');
                                var gTitle = (gName + (gContigs.length > 0 ? ' — Click to spotlight all ' + gContigs.length + ' implicated contig(s) (Shift+Click to compare)' : '')).replace(/"/g, '&quot;');
                                var gNameHtml = (gContigs.length > 0)
                                    ? '<a href="javascript:void(0)" onclick="window.toggleLocusGenomeSpotlight(\'' + safeContigCsv + '\', \'' + roleKey + '\', event); return false;" style="' + gLinkStyle + '" title="' + gTitle + '">' + safeShortG + '</a>'
                                    : '<span title="' + gTitle + '">' + safeShortG + '</span>';

                                var contigLinks = gContigs.slice(0, 3).map(function(cid) {
                                    var safeCid = cid.replace(/'/g, "&apos;");
                                    var isSelected = Boolean(spotContigs[cid]);
                                    var pillStyle;
                                    if (isSelected) {
                                        pillStyle = isEvent
                                            ? 'display:inline-block; padding:0px 5px; background:#d500f9; color:#fff; border:1px solid #6a1b9a; border-radius:8px; font-weight:bold; text-decoration:none;'
                                            : 'display:inline-block; padding:0px 5px; background:#0288d1; color:#fff; border:1px solid #01579b; border-radius:8px; font-weight:bold; text-decoration:none;';
                                    } else {
                                        pillStyle = isEvent
                                            ? 'display:inline-block; padding:0px 5px; background:#fff; color:#6a1b9a; border:1px solid #ce93d8; border-radius:8px; text-decoration:none;'
                                            : 'display:inline-block; padding:0px 5px; background:#fff; color:#01579b; border:1px solid #81d4fa; border-radius:8px; text-decoration:none;';
                                    }
                                    return '<a href="javascript:void(0)" onclick="window.toggleLocusContigSpotlight(\'' + safeCid + '\', \'' + roleKey + '\', event); return false;" style="' + pillStyle + '" title="Click to highlight ' + safeCid + ' path &amp; direction in this locus (Shift+Click to compare multiple)">' + cid + (isSelected ? ' &#10003;' : '') + '</a>';
                                }).join(' ');
                                if (gContigs.length > 3) contigLinks += ' +' + (gContigs.length - 3);
                                items.push('<div style="margin-bottom:3px;">&bull; ' + gNameHtml + copyBadge + (contigLinks ? ' ' + contigLinks : '') + '</div>');
                            });
                            if (gKeys.length > maxItems) {
                                items.push('<div style="color:#777; font-style:italic;">+ ' + (gKeys.length - maxItems) + ' more genomes</div>');
                            }
                            return items.join('');
                        };

                        html += '<details open style="margin-bottom:6px; padding-bottom:6px; border-bottom:1px solid #f0e6f5; font-size:0.92em;">';
                        html += '<summary style="cursor:pointer; font-weight:bold; color:#333; outline:none; display:flex; justify-content:space-between; align-items:center;">';
                        html += '<span>Relative Genomes &amp; Contigs at Locus</span>';
                        if (hasSpot) {
                            html += '<a href="javascript:void(0)" onclick="window.clearLocusContigSpotlight(event); return false;" style="font-size:0.88em; color:#a94442; font-weight:bold; text-decoration:underline;" title="Reset contig spotlight and restore full locus colors">Reset Spotlight</a>';
                        }
                        html += '</summary>';
                        html += '<div style="font-size:0.84em; color:#666; margin:2px 0 4px 0;">Click any <b>genome name</b> or <b>contig ID</b> to spotlight its path &amp; direction (vivid in locus, softer tint outside; Shift+Click to compare):</div>';
                        html += '<div style="margin-top:4px;">';
                        html += '<div style="margin-bottom:4px; padding:4px; background:#fdf4ff; border-left:3px solid #d500f9;"><b style="color:#6a1b9a;">' + curLoc.eventRoleTitle + ' (' + curLoc.eventGenomes.length + ' gen, ' + curLoc.eventContigs.length + ' seq):</b>' + formatGenomeList(curLoc.eventGenomes, curLoc.eventContigs, true) + '</div>';
                        if (curLoc.refGenomes.length > 0 || curLoc.refContigs.length > 0) {
                            html += '<div style="padding:4px; background:#e1f5fe; border-left:3px solid #0288d1;"><b style="color:#01579b;">' + curLoc.refRoleTitle + ' (' + curLoc.refGenomes.length + ' gen, ' + curLoc.refContigs.length + ' seq):</b>' + formatGenomeList(curLoc.refGenomes, curLoc.refContigs, false) + '</div>';
                        }
                        html += '</div></details>';

                        var renderNodeChips = function(nodeIds, isAnchor, compactCopyMode) {
                            var maxChips = 10;
                            var shown = nodeIds.slice(0, maxChips);
                            var chipHtml = '';
                            shown.forEach(function(nid) {
                                var nObj = curLoc.nodeById[nid];
                                var nIdx = curLoc.nodeIdxById[nid];
                                if (!nObj || typeof nIdx === 'undefined') return;
                                var rawLbl = String(nObj.label || nid);
                                var shortLbl = rawLbl.length > 26 ? rawLbl.substr(0, 24) + '...' : rawLbl;
                                var safeLbl = shortLbl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                var copyBadge = (!isAnchor && curLoc.nodeBadges && curLoc.nodeBadges[nid]) ? curLoc.nodeBadges[nid] : '';
                                var gCount = (nObj.genomes) ? Object.keys(nObj.genomes).length : 0;
                                var nSpecEntry = (specData && specData.byNodeId) ? specData.byNodeId[nid] : null;
                                var specBadgeHtml = '';
                                var specTooltipSuffix = '';
                                if (nSpecEntry && nSpecEntry.categories) {
                                    var sTags = [];
                                    var sColor = '#d32f2f';
                                    specMetaList.forEach(function(sm) {
                                        if (nSpecEntry.categories[sm.property]) {
                                            if (sTags.length === 0) sColor = sm.color;
                                            sTags.push(sm.tag);
                                        }
                                    });
                                    if (sTags.length > 0) {
                                        specBadgeHtml = ' <span style="color:' + sColor + '; font-weight:bold;">&#9670;[' + sTags.join('/') + ']</span>';
                                        specTooltipSuffix = ' | Specialty Gene: ' + Object.keys(nSpecEntry.categories).join(', ');
                                    }
                                }
                                var fullTitle = ('Node #' + nid + (copyBadge ? ' [' + copyBadge + ']' : '') + ': ' + rawLbl + ' (' + gCount + ' genomes)' + specTooltipSuffix + ' — Click to inspect features').replace(/"/g, '&quot;');
                                var cStyle = isAnchor
                                    ? 'display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#e8f5e9; border:1px solid #2e7d32; border-radius:10px; color:#1b5e20; font-weight:bold; text-decoration:none; font-size:0.9em;'
                                    : 'display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#f3e5f5; border:1px solid #ab47bc; border-radius:10px; color:#4a148c; font-weight:bold; text-decoration:none; font-size:0.9em;';
                                var badgeSpan = copyBadge
                                    ? '<span style="display:inline-block; padding:0px 4px; margin-right:3px; background:#4a148c; color:#fff; border-radius:6px; font-size:0.88em;">' + copyBadge + '</span>'
                                    : '';
                                var chipText = compactCopyMode
                                    ? (badgeSpan + '#' + nid + ' <span style="font-weight:normal; color:#6a1b9a;">(' + gCount + 'g)</span>')
                                    : (badgeSpan + '<span style="opacity:0.85;">#' + nid + '</span> ' + safeLbl);
                                chipHtml += '<a href="javascript:void(0)" style="' + cStyle + '" onclick="window.inspectNodeFromLocus(' + nIdx + '); return false;" title="' + fullTitle + '">' + chipText + specBadgeHtml + '</a>';
                            });
                            if (nodeIds.length > maxChips) {
                                chipHtml += '<span style="font-size:0.85em; color:#777;"> +' + (nodeIds.length - maxChips) + ' more</span>';
                            }
                            return chipHtml;
                        };

                        if (activePhenom === 'breaks' && curLoc.scaffoldEndpointIds && curLoc.scaffoldEndpointIds.length > 0) {
                            html += '<div style="margin-bottom:4px;"><b>Contig Break Endpoints (' + curLoc.scaffoldEndpointIds.length + ' — canvas badges C1, C2):</b><br>' + renderNodeChips(curLoc.scaffoldEndpointIds, false, false) + '</div>';
                            if (curLoc.scaffoldGapIds && curLoc.scaffoldGapIds.length > 0) {
                                html += '<div style="margin-bottom:4px;"><b style="color:#01579b;">Bridged Scaffold Gap Nodes (' + curLoc.scaffoldGapIds.length + ' — spanned by Blue reference):</b><br>' + renderNodeChips(curLoc.scaffoldGapIds, false, false) + '</div>';
                            }
                        } else if (curLoc.paralogGroups && curLoc.paralogGroups.length > 0 && (activePhenom === 'tandem_repeats' || activePhenom === 'fragmented_paralogs' || activePhenom === 'remote_cnv')) {
                            html += '<div style="margin-bottom:5px;"><b>Focal Duplicated / Paralog Families (' + curLoc.paralogGroups.length + (curLoc.paralogGroups.length === 1 ? ' group, ' : ' groups, ') + curLoc.focalNodeIds.length + ' nodes — canvas badges A1, A2...):</b>';
                            curLoc.paralogGroups.slice(0, 8).forEach(function(grp) {
                                var safeGrpLbl = String(grp.label || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                if (safeGrpLbl.length > 38) safeGrpLbl = safeGrpLbl.substr(0, 36) + '...';
                                var metaParts = [];
                                if (grp.cnvClusterId) metaParts.push('CNV #' + grp.cnvClusterId);
                                if (grp.familyId) metaParts.push(grp.familyId);
                                if (grp.maxCopies > 1) metaParts.push('up to ' + grp.maxCopies + 'x/gen');
                                var metaStr = metaParts.length > 0 ? (' <span style="color:#6a1b9a; font-weight:normal; font-size:0.88em;">[' + metaParts.join(' &middot; ') + ']</span>') : '';
                                html += '<div style="margin:3px 0; padding:3px 5px; background:#faf4fc; border-left:3px solid #8e24aa; border-radius:2px;">';
                                html += '<div style="font-size:0.9em;"><b>Group ' + grp.groupLetter + ':</b> ' + safeGrpLbl + metaStr + '</div>';
                                html += '<div>' + renderNodeChips(grp.nodeIds, false, true) + '</div>';
                                html += '</div>';
                            });
                            if (curLoc.paralogGroups.length > 8) {
                                html += '<div style="font-size:0.85em; color:#777;">+ ' + (curLoc.paralogGroups.length - 8) + ' more paralog groups</div>';
                            }
                            html += '</div>';
                        } else {
                            html += '<div style="margin-bottom:4px;"><b>Focal Genes (' + curLoc.focalNodeIds.length + '):</b><br>' + renderNodeChips(curLoc.focalNodeIds, false, false) + '</div>';
                        }
                        if (curLoc.anchorNodeIds.length > 0) {
                            html += '<div style="margin-bottom:5px;"><b style="color:#1b5e20;">Flanking Anchors (' + curLoc.anchorNodeIds.length + '):</b><br>' + renderNodeChips(curLoc.anchorNodeIds, true, false) + '</div>';
                        }
                        if (curLoc.remoteSites && curLoc.remoteSites.length > 1) {
                            var curSiteIdx = (window.GexfJS && GexfJS.params && typeof GexfJS.params.activeRemoteSiteIndex === 'number') ? GexfJS.params.activeRemoteSiteIndex : -1;
                            html += '<div style="margin-bottom:5px;"><b style="color:#01579b;">Remote Copy Sites (' + curLoc.remoteSites.length + '):</b><br>';
                            var allSiteStyle = (curSiteIdx === -1)
                                ? 'display:inline-block; margin:2px 3px 2px 0; padding:1px 7px; background:#0277bd; border:1px solid #01579b; border-radius:10px; color:#fff; font-weight:bold; text-decoration:none; font-size:0.86em;'
                                : 'display:inline-block; margin:2px 3px 2px 0; padding:1px 7px; background:#e1f5fe; border:1px solid #0288d1; border-radius:10px; color:#01579b; font-weight:bold; text-decoration:none; font-size:0.86em;';
                            html += '<a href="javascript:void(0)" style="' + allSiteStyle + '" onclick="window.focusRemoteSite(-1); return false;" title="Zoom out to frame all ' + curLoc.remoteSites.length + ' remote copy sites of this cluster">All ' + curLoc.remoteSites.length + ' Sites</a>';
                            curLoc.remoteSites.slice(0, 10).forEach(function(st, sIdx) {
                                var isSelSite = (curSiteIdx === sIdx);
                                var sStyle = isSelSite
                                    ? 'display:inline-block; margin:2px 3px 2px 0; padding:1px 7px; background:#0277bd; border:1px solid #01579b; border-radius:10px; color:#fff; font-weight:bold; text-decoration:none; font-size:0.86em;'
                                    : 'display:inline-block; margin:2px 3px 2px 0; padding:1px 7px; background:#e1f5fe; border:1px solid #0288d1; border-radius:10px; color:#01579b; font-weight:bold; text-decoration:none; font-size:0.86em;';
                                var sLabel = 'Site #' + (sIdx + 1) + ': ' + st.blockLabel + ' (' + st.focalNodeIds.length + ')';
                                html += '<a href="javascript:void(0)" style="' + sStyle + '" onclick="window.focusRemoteSite(' + sIdx + '); return false;" title="Zoom camera to remote copy Site #' + (sIdx + 1) + ' while keeping all remote copies highlighted">' + sLabel + '</a>';
                            });
                            if (curLoc.remoteSites.length > 10) {
                                html += '<span style="font-size:0.85em; color:#777;"> +' + (curLoc.remoteSites.length - 10) + ' more</span>';
                            }
                            html += '</div>';
                        }
                        if (curLoc.relatedParalogLoci && curLoc.relatedParalogLoci.length > 0) {
                            html += '<div style="margin-bottom:5px;"><b style="color:#0277bd;">Distant Paralogous Loci (' + curLoc.relatedParalogLoci.length + '):</b><br>';
                            var maxRel = 8;
                            curLoc.relatedParalogLoci.slice(0, maxRel).forEach(function(rel) {
                                var relNum = rel.index + 1;
                                var cText = rel.sharedClusters && rel.sharedClusters.length > 0 ? (' [CNV ' + rel.sharedClusters.slice(0, 3).join(',') + ']') : '';
                                var safeRelLbl = ('Locus #' + relNum + ': ' + rel.shortTitle + cText).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                                html += '<a href="javascript:void(0)" style="display:inline-block; margin:2px 3px 2px 0; padding:1px 6px; background:#e1f5fe; border:1px solid #0288d1; border-radius:10px; color:#01579b; font-weight:bold; text-decoration:none; font-size:0.88em;" onclick="window.selectPhenomenonLocus(' + rel.index + '); return false;" title="Jump to distant paralogous copy at Locus #' + relNum + '">' + safeRelLbl + ' &#8599;</a>';
                            });
                            if (curLoc.relatedParalogLoci.length > maxRel) {
                                html += '<span style="font-size:0.85em; color:#777;"> +' + (curLoc.relatedParalogLoci.length - maxRel) + ' more</span>';
                            }
                            html += '</div>';
                        }

                        html += '</div>';
                    }
                    html += '</div>';
                }

                html += '<div style="margin-bottom:3px;"><b>Highlighted Nodes:</b> ' + activeMeta.nodesDesc + '</div>';
                html += '<div style="margin-bottom:3px;"><b>Highlighted Edges:</b> ' + activeMeta.edgesDesc + '</div>';
                html += '<div style="color:#555;"><b>Workspace Report:</b> <code>' + activeMeta.tsvReport + '</code></div>';
                html += '</div>';
            }
            html += '</div></details>';

            // Parameters
            if (s.parameters) {
                var paramsText = JSON.stringify(s.parameters).replace(/[{""}]/g, '').replace(/:/g, ': ');
                html += '<div style="font-size:0.9em; margin-bottom:14px; color:#666;"><b>Params:</b> ' + paramsText + '</div>';
            }
            
            var pins = (window.GexfJS && GexfJS.params) ? (GexfJS.params.userPins || {}) : {};
            var pinKeys = Object.keys(pins);
            var hasPins = pinKeys.length > 0;
            // Enforce mutually exclusive color-layer invariant (if no pins exist, Core Conservation Heatmap is active)
            var isPinsLayerActive = Boolean(hasPins && window.GexfJS && GexfJS.params && !GexfJS.params.pinsMuted);
            var isDefMuted = isPinsLayerActive;
            if (window.GexfJS && GexfJS.params) {
                GexfJS.params.pinsMuted = !isPinsLayerActive;
                GexfJS.params.muteDefaultColors = isPinsLayerActive;
            }

            var activeColorEyeStyle = 'cursor:pointer; margin-left:8px; color:#1565c0; background:#e3f2fd; border:1px solid #90caf9; border-radius:4px; padding:2px 6px;';
            var inactiveColorEyeStyle = 'cursor:pointer; margin-left:8px; color:#6b93bd; background:#f4f8fd; border:1px dashed #bdd7f5; border-radius:4px; padding:2px 6px;';

            var defEyeIcon = isDefMuted ? 'fa icon-eye-slash' : 'fa icon-eye';
            var defEyeStyle = isDefMuted
                ? inactiveColorEyeStyle
                : (hasPins ? activeColorEyeStyle : 'margin-left:8px; color:#1565c0; background:#e3f2fd; border:1px solid #90caf9; border-radius:4px; padding:2px 6px;');
            var defEyeTitle = isDefMuted
                ? 'Switch color layer to Core Conservation Heatmap (mutes Pinned Manifest colors)'
                : (hasPins ? 'Core Conservation Heatmap color layer active (click to switch to Pinned Manifest colors)' : 'Core Conservation Heatmap color layer active');
            var defLegendOpacity = isDefMuted ? '0.55' : '1.0';

            var curConsPct = (window.GexfJS && GexfJS.params && typeof GexfJS.params.minConservationPct === 'number') ? GexfJS.params.minConservationPct : 0;
            var consPassCount = 0;
            if (curConsPct > 0 && window.GexfJS && GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) {
                for (var cpi = 0; cpi < GexfJS.graph.nodeList.length; cpi++) {
                    var cpn = GexfJS.graph.nodeList[cpi];
                    if (cpn && ((typeof cpn.genomeConservationPct === 'number' ? cpn.genomeConservationPct : 100) + 1e-6 >= curConsPct)) {
                        consPassCount++;
                    }
                }
            }
            var consStops = [
                { pct: 0, label: 'All', bg: '#7c838e', border: '#5c636e', tip: 'Show all nodes (>0% conservation, including single-genome accessory)' },
                { pct: 25, label: '&ge;25%', bg: '#e6c000', border: '#b39500', tip: 'Filter graph to nodes conserved in at least 25% of genomes (click again to clear)' },
                { pct: 50, label: '&ge;50%', bg: '#ff9e00', border: '#cc7e00', tip: 'Filter graph to nodes conserved in at least 50% of genomes (click again to clear)' },
                { pct: 75, label: '&ge;75%', bg: '#ff5912', border: '#c93f05', tip: 'Filter graph to nodes conserved in at least 75% of genomes (soft core; click again to clear)' },
                { pct: 100, label: '100%', bg: '#ee0e26', border: '#b3001c', tip: 'Filter graph to strict core nodes present in 100% of genomes (click again to clear)' }
            ];

            html += '<div style="margin-bottom:14px;">';
            html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:4px;">';
            html += '<h4 style="margin:0; display:flex; align-items:center;">';
            html += 'Core Conservation Heatmap <span style="font-weight:normal; font-size:0.85em; color:#666; margin-left:4px; opacity:' + defLegendOpacity + ';">(Default Colors)</span>';
            html += '<i class="' + defEyeIcon + '" style="' + defEyeStyle + '" onclick="window.toggleMuteDefaultColors();" title="' + defEyeTitle + '"></i>';
            html += '</h4>';
            if (curConsPct > 0) {
                html += '<a href="javascript:void(0)" onclick="window.toggleConservationThreshold(0, event); return false;" style="font-size:0.78em; padding:1px 7px; background:#d9534f; color:#fff; border-radius:10px; text-decoration:none; font-weight:bold; flex-shrink:0;" title="Clear conservation threshold filter and show all nodes">&ge;' + curConsPct + '% (' + consPassCount + ') &#10006;</a>';
            }
            html += '</div>';
            html += '<div style="font-size:0.78em; color:#334155; display:flex; align-items:center; flex-wrap:wrap; gap:3px;">';
            consStops.forEach(function(st, sIdx) {
                var isActStop = (curConsPct === st.pct && st.pct > 0) || (curConsPct === 0 && st.pct === 0);
                var chipStyle = (st.pct > 0 && curConsPct === st.pct)
                    ? 'display:inline-flex; align-items:center; gap:3px; padding:1px 5px; border-radius:4px; background:#e0f2fe; border:1.5px solid #0284c7; color:#0c4a6e; font-weight:bold; text-decoration:none; cursor:pointer;'
                    : ((st.pct === 0 && curConsPct === 0)
                        ? 'display:inline-flex; align-items:center; gap:3px; padding:1px 5px; border-radius:4px; background:#f1f5f9; border:1px solid #94a3b8; color:#1e293b; font-weight:600; text-decoration:none; cursor:pointer;'
                        : 'display:inline-flex; align-items:center; gap:3px; padding:1px 5px; border-radius:4px; background:#ffffff; border:1px solid #dbe2ea; color:#475569; text-decoration:none; cursor:pointer;');
                html += '<a href="javascript:void(0)" onclick="window.toggleConservationThreshold(' + st.pct + ', event); return false;" style="' + chipStyle + '" title="' + st.tip + '">';
                html += '<span style="display:inline-block; width:9px; height:9px; background:' + st.bg + '; border-radius:2px; border:1px solid ' + st.border + '; opacity:' + (isActStop ? '1.0' : defLegendOpacity) + ';"></span>';
                html += '<span>' + st.label + '</span></a>';
                if (sIdx < consStops.length - 1) {
                    html += '<span style="color:#94a3b8; font-size:0.9em;">&rarr;</span>';
                }
            });
            html += '</div>';
            html += '<div style="font-size:0.72em; color:#64748b; margin-top:2px;">Click any % threshold to filter nodes by genome conservation</div>';
            html += '</div>';

            var isMuted = !isPinsLayerActive;
            var eyeIcon = isMuted ? 'fa icon-eye-slash' : 'fa icon-eye';
            var pinColorEyeStyle = isMuted ? inactiveColorEyeStyle : activeColorEyeStyle;
            var eyeTitle = isMuted
                ? 'Switch color layer to Pinned Manifest colors (mutes Core Conservation Heatmap)'
                : 'Pinned Manifest color layer active (click to switch to Core Conservation Heatmap)';
            var swatchOpacity = isMuted ? '0.45' : '1.0';

            var activePinsFilter = (window.GexfJS && GexfJS.params && GexfJS.params.activePinFilter) ? GexfJS.params.activePinFilter : {};
            var pinFilterCount = Object.keys(activePinsFilter).filter(function(k) { return Boolean(pins[k]); }).length;
            var pinFilterActive = pinFilterCount > 0;

            // 1. Header with Blue Color-Layer Eyeball (left) and Subgraph Filter status/reset (right)
            html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:5px;">';
            html += '<h4 style="margin:0; display:flex; align-items:center;">';
            html += 'Pinned Manifest ';
            if (hasPins) {
                html += '<i class="' + eyeIcon + '" style="' + pinColorEyeStyle + '" onclick="window.toggleMutePins();" title="' + eyeTitle + '"></i>';
            }
            html += '</h4>';
            if (pinFilterActive) {
                html += '<a href="javascript:void(0)" onclick="window.resetPinFilter(); return false;" style="font-size:0.8em; padding:2px 8px; background:#d9534f; color:#fff; border-radius:10px; text-decoration:none; font-weight:bold;" title="Clear all active pinned item filters and restore the full graph">Reset Filter (' + pinFilterCount + ')</a>';
            } else if (hasPins) {
                html += '<span style="font-size:0.78em; color:#777;" title="Click a grey row eye icon to isolate that pinned selection in the graph"><i class="fa icon-eye"></i> click eye to filter</span>';
            }
            html += '</div>';

            // 2. Single scrollable container with per-row Subgraph Filter eyeballs
            html += '<div id="gexf-pinned-manifest-scroll" style="max-height: 200px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; font-size: 0.9em; background-color: #fafafa; margin-bottom: 15px;">';

            if (hasPins) {
                html += '<ul style="margin:0; padding-left:4px; list-style-type: none;">';
                pinKeys.forEach(function(pinName) {
                    var pinColor = pins[pinName].color;
                    var safePinName = String(pinName).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                    var isPinFiltered = Boolean(activePinsFilter[pinName]);
                    var pEyeClass = (pinFilterActive && !isPinFiltered) ? 'fa icon-eye-slash' : 'fa icon-eye';
                    var pEyeStyle = isPinFiltered
                        ? 'cursor:pointer; margin-right:6px; color:#1f77b4; background:#dbeeff; padding:2px 4px; border-radius:4px; border:1px solid #90caf9; flex-shrink:0;'
                        : (pinFilterActive
                            ? 'cursor:pointer; margin-right:6px; color:#bbb; padding:2px 4px; flex-shrink:0;'
                            : 'cursor:pointer; margin-right:6px; color:#888; padding:2px 4px; flex-shrink:0;');
                    var pEyeTitle = isPinFiltered
                        ? 'Pinned selection is visible in graph filter (click to remove from filter)'
                        : (pinFilterActive
                            ? 'Pinned selection is hidden (click to add to visible graph)'
                            : 'Isolate only this pinned selection in the graph');
                    var pRowOpacity = (pinFilterActive && !isPinFiltered) ? '0.6' : '1.0';

                    html += '<li style="margin-bottom: 5px; display: flex; align-items: center; opacity:' + pRowOpacity + ';">';
                    html += '<i class="' + pEyeClass + '" style="' + pEyeStyle + '" onclick="window.togglePinFilter(\'' + safePinName + '\', event); return false;" title="' + pEyeTitle + '"></i>';
                    html += '<span onclick="window.openPinColorMenu(\'' + safePinName + '\', this, event);" title="Click to change pinned color or name" style="display:inline-block; width:14px; height:14px; background-color:' + pinColor + '; border:1px solid #777; border-radius:2px; margin-right:8px; flex-shrink: 0; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,0.12); opacity:' + swatchOpacity + ';"></span>';
                    html += '<span style="flex-grow: 1; word-wrap: break-word;">' + pinName + '</span>';
                    html += '<a href="javascript:void(0)" onclick="window.removePin(\'' + safePinName + '\'); return false;" style="color:#d9534f; text-decoration:none; font-weight:bold; font-size: 1.1em; padding-left: 8px;" title="Remove Pin">&#10006;</a>';
                    html += '</li>';
                });
                html += '</ul>';
            } else {
                // No pins, show the empty state message inside the same box
                html += '<div style="color:#999; font-style:italic; padding-left:5px;">No pinned items.</div>';
            }
            
            html += '</div>';

            if (s['block_manifest'] && s['block_manifest'].length > 0) {
                var activeBlocks = (window.GexfJS && GexfJS.params && GexfJS.params.activeBlockFilter) ? GexfJS.params.activeBlockFilter : {};
                var blockFilterCount = Object.keys(activeBlocks).length;
                var blockFilterActive = blockFilterCount > 0;

                html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:2px;">';
                html += '<h4 style="margin:0;">Syntenic Blocks</h4>';
                if (blockFilterActive) {
                    html += '<a href="javascript:void(0)" onclick="window.resetBlockFilter(); return false;" style="font-size:0.8em; padding:2px 8px; background:#d9534f; color:#fff; border-radius:10px; text-decoration:none; font-weight:bold;" title="Clear all active block filters and restore the full graph">Reset Filter (' + blockFilterCount + ')</a>';
                } else {
                    html += '<span style="font-size:0.78em; color:#777;" title="Click an eye icon next to any block to isolate it in the graph"><i class="fa icon-eye"></i> click eye to filter</span>';
                }
                html += '</div>';
                html += '<div style="font-size:0.78em; color:#666; margin-bottom:5px;">Auto-pinned by block color; click a block to highlight or its eye icon to filter</div>';
                html += '<div id="gexf-block-manifest-scroll" style="max-height: 250px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; font-size: 0.9em; background-color: #fafafa; margin-bottom: 15px;">';
                html += '<ul style="margin:0; padding-left:4px; list-style-type: none;">';
                
                s['block_manifest'].forEach(function(blockName) {
                    var isBlockActive = Boolean(activeBlocks[blockName]);
                    var bEyeClass = (blockFilterActive && !isBlockActive) ? 'fa icon-eye-slash' : 'fa icon-eye';
                    var bEyeStyle = isBlockActive
                        ? 'cursor:pointer; margin-right:6px; color:#1f77b4; background:#dbeeff; padding:2px 4px; border-radius:4px; border:1px solid #90caf9;'
                        : (blockFilterActive
                            ? 'cursor:pointer; margin-right:6px; color:#bbb; padding:2px 4px;'
                            : 'cursor:pointer; margin-right:6px; color:#888; padding:2px 4px;');
                    var bEyeTitle = isBlockActive
                        ? 'Block is visible in graph filter (click to remove from filter)'
                        : (blockFilterActive
                            ? 'Block is hidden (click to add this block to the visible graph)'
                            : 'Isolate this block in the graph (hide unselected blocks)');
                    var bRowOpacity = (blockFilterActive && !isBlockActive) ? '0.6' : '1.0';
                    var blockPinName = "Block: " + blockName;
                    var safeBlockPinName = String(blockPinName).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                    var blockPinObj = (pins && pins[blockPinName]) ? pins[blockPinName] : null;
                    var blockSwatchHtml = blockPinObj && blockPinObj.color
                        ? '<span onclick="window.openPinColorMenu(\'' + safeBlockPinName + '\', this, event);" title="Click to change pinned color" style="display:inline-block; width:11px; height:11px; background-color:' + blockPinObj.color + '; border:1px solid #888; border-radius:2px; margin-right:6px; flex-shrink:0; cursor:pointer;"></span>'
                        : '';

                    html += '<li style="margin-bottom:3px; display:flex; align-items:center; opacity:' + bRowOpacity + ';">';
                    html += '<i class="' + bEyeClass + '" style="' + bEyeStyle + '" onclick="window.toggleBlockFilter(\'' + blockName + '\', event); return false;" title="' + bEyeTitle + '"></i>';
                    html += blockSwatchHtml;
                    html += '<a href="javascript:void(0)" onclick="window.highlightSpecial(\'block\', \'' + blockName + '\'); return false;" title="Highlight Block: ' + blockName + '">' + blockName + '</a>';
                    html += '</li>';
                });
                
                html += '</ul>';
                html += '</div>';
            }
            
            // Genome Manifest (Collapsible with Eyeball Solo/Isolate Graph Filter)
            if (s.contig_map) {
                var loaderHtml = this.namesLoading ? ' <span style="font-size:0.8em; color:#666; font-weight:normal; margin-left:6px;"><i class="fa fa-spinner fa-spin"></i> getting names...</span>' : '';
                var activeGenomes = (window.GexfJS && GexfJS.params && GexfJS.params.activeGenomeFilter) ? GexfJS.params.activeGenomeFilter : {};
                var activeContigs = (window.GexfJS && GexfJS.params && GexfJS.params.activeContigFilter) ? GexfJS.params.activeContigFilter : {};
                var filterCount = Object.keys(activeGenomes).length + Object.keys(activeContigs).length;
                var filterActive = filterCount > 0;
                this.expandedGenomes = this.expandedGenomes || {};

                var activePathKeyNow = (window.GexfJS && GexfJS.params && GexfJS.params.path_active && this._activeHighlightedPathKey)
                    ? this._activeHighlightedPathKey
                    : null;

                html += '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:5px;">';
                html += '<h4 style="margin:0;">Genome Manifest' + loaderHtml + '</h4>';
                if (filterActive) {
                    html += '<a href="javascript:void(0)" onclick="window.resetManifestFilter(); return false;" style="font-size:0.8em; padding:2px 8px; background:#d9534f; color:#fff; border-radius:10px; text-decoration:none; font-weight:bold;" title="Clear all active genome/contig filters and restore the full graph">Reset Filter (' + filterCount + ')</a>';
                } else {
                    html += '<span style="font-size:0.78em; color:#777;" title="Click an eye icon next to any genome or contig to isolate it in the graph"><i class="fa icon-eye"></i> click eye to filter</span>';
                }
                html += '</div>';
                html += '<div id="gexf-genome-manifest-scroll" style="max-height: 350px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; font-size: 0.9em; background-color: #fafafa; margin-bottom: 15px;">';
                
                Object.keys(s.contig_map).forEach(lang.hitch(this, function(genomeId) {
                    var contigs = s.contig_map[genomeId];
                    var displayGenomeName = (this.genomeNameMap && this.genomeNameMap[genomeId]) ? this.genomeNameMap[genomeId] : genomeId;
                    var safeGenomeName = displayGenomeName.replace(/'/g, "&apos;");

                    var isGenomeActive = Boolean(activeGenomes[genomeId]);
                    var isGenomePathHl = (activePathKeyNow === (genomeAttrId + '|' + genomeId));
                    var hasActiveChildContig = contigs.some(function(cid) { return Boolean(activeContigs[cid]); });
                    var gEyeClass = (filterActive && !isGenomeActive) ? 'fa icon-eye-slash' : 'fa icon-eye';
                    var gEyeStyle = isGenomeActive
                        ? 'cursor:pointer; margin-right:6px; color:#1f77b4; background:#dbeeff; padding:2px 4px; border-radius:4px; border:1px solid #90caf9;'
                        : (filterActive
                            ? 'cursor:pointer; margin-right:6px; color:#bbb; padding:2px 4px;'
                            : 'cursor:pointer; margin-right:6px; color:#888; padding:2px 4px;');
                    var gEyeTitle = isGenomeActive
                        ? 'Genome is visible in graph filter (click to remove from filter)'
                        : (filterActive
                            ? 'Genome is hidden (click to add this genome to the visible graph)'
                            : 'Isolate this genome in the graph (hide unselected genomes)');
                    var rowOpacity = (filterActive && !isGenomeActive && !hasActiveChildContig) ? '0.6' : '1.0';
                    var openAttr = this.expandedGenomes[genomeId] ? ' open' : '';
                    var gHlStyle = isGenomePathHl
                        ? 'background:#fdf0ff; color:#6a1b9a; border:1px solid #d580ff; border-radius:4px; padding:0px 5px; font-weight:bold; text-decoration:none;'
                        : '';
                    var gHlTitle = isGenomePathHl
                        ? 'Genome path highlighted on graph — click again to turn off'
                        : 'Click to highlight Genome Path on graph (click again to turn off)';
                    
                    html += '<details' + openAttr + ' ontoggle="window.onGenomeDetailsToggle(\'' + genomeId + '\', this.open)" style="margin-bottom: 4px; opacity:' + rowOpacity + ';">';
                    html += '<summary style="cursor:pointer; outline:none; font-weight:bold;">';
                    html += '<i class="' + gEyeClass + '" style="' + gEyeStyle + '" onclick="window.toggleGenomeFilter(\'' + genomeId + '\', event); return false;" title="' + gEyeTitle + '"></i>';
                    html += '<a href="javascript:void(0)" style="' + gHlStyle + '" onclick="window.doHighlightPath(undefined, \'' + genomeId + '\', \'' + genomeAttrId + '\', \'Genome: ' + safeGenomeName + '\', event); return false;" title="' + gHlTitle + '">' + displayGenomeName + (isGenomePathHl ? ' &#10003;' : '') + '</a>';
                    html += ' <span style="font-weight:normal; color:#666;">(' + contigs.length + ' contigs)</span>';
                    html += '</summary>';
                    
                    html += '<ul style="margin-top:2px; padding-left:22px; list-style-type: none;">';
                    contigs.forEach(lang.hitch(this, function(contigId) {
                        var seqDesc = (this.sequenceNameMap && this.sequenceNameMap[contigId]) ? this.sequenceNameMap[contigId] : '';
                        var safeContigName = contigId.replace(/'/g, "&apos;");
                        var isContigActive = Boolean(activeContigs[contigId]);
                        var isContigPathHl = (activePathKeyNow === (sequenceAttrId + '|' + contigId));
                        var cEyeClass = (filterActive && !isContigActive && !isGenomeActive) ? 'fa icon-eye-slash' : 'fa icon-eye';
                        var cEyeStyle = isContigActive
                            ? 'cursor:pointer; margin-right:5px; color:#1f77b4; background:#dbeeff; padding:1px 3px; border-radius:3px; border:1px solid #90caf9;'
                            : (filterActive && !isGenomeActive
                                ? 'cursor:pointer; margin-right:5px; color:#ccc;'
                                : 'cursor:pointer; margin-right:5px; color:#888;');
                        var cEyeTitle = isContigActive
                            ? 'Contig is visible in graph filter (click to remove)'
                            : 'Isolate/Add this contig in the graph filter';
                        var descSpan = seqDesc ? ' <span style="color:#666; font-size:0.88em;" title="' + seqDesc.replace(/"/g, '&quot;') + '">&mdash; ' + seqDesc + '</span>' : '';
                        var cHlStyle = isContigPathHl
                            ? 'background:#fdf0ff; color:#6a1b9a; border:1px solid #d580ff; border-radius:4px; padding:0px 5px; font-weight:bold; text-decoration:none;'
                            : '';
                        var cHlTitle = isContigPathHl
                            ? ('Replicon path highlighted on graph — click again to turn off' + (seqDesc ? ': ' + seqDesc.replace(/"/g, '&quot;') : ''))
                            : ('Click to highlight Contig Path (click again to turn off)' + (seqDesc ? ': ' + seqDesc.replace(/"/g, '&quot;') : ''));
                        
                        html += '<li style="margin-bottom:2px;">';
                        html += '<i class="' + cEyeClass + '" style="' + cEyeStyle + '" onclick="window.toggleContigFilter(\'' + contigId + '\', event); return false;" title="' + cEyeTitle + '"></i>';
                        html += '<a href="javascript:void(0)" style="' + cHlStyle + '" onclick="window.doHighlightPath(undefined, \'' + contigId + '\', \'' + sequenceAttrId + '\', \'Contig: ' + safeContigName + '\', event); return false;" title="' + cHlTitle + '">' + contigId + (isContigPathHl ? ' &#10003;' : '') + '</a>' + descSpan;
                        html += '</li>';
                    }));
                    html += '</ul>';
                    html += '</details>';
                }));
                
                html += '</div>';
            }

            html += '</div>';
            
            // Snapshot scroll positions of inner manifest lists & outer detail panel containers before replacing innerHTML
            var rootNode = this.itemDetailPanel.customDisplayNode;
            var savedInnerScrolls = {};
            ['gexf-pinned-manifest-scroll', 'gexf-block-manifest-scroll', 'gexf-genome-manifest-scroll'].forEach(function(boxId) {
                var el = rootNode.querySelector('#' + boxId);
                if (el && el.scrollTop > 0) {
                    savedInnerScrolls[boxId] = el.scrollTop;
                }
            });
            var savedAncestorScrolls = [];
            var anc = rootNode;
            while (anc && anc !== document.body) {
                if (anc.scrollTop > 0) {
                    savedAncestorScrolls.push({ el: anc, top: anc.scrollTop });
                }
                anc = anc.parentNode;
            }

            // Sync Action Bar (COPY, FEATURES, GENOMES, GROUP, PIN) to active Tree highlight or active Graph Annotation / Specialty Genes visit card
            this.syncVisitCardActionBarSelection();
            this.itemDetailPanel.set('selection',[]);
            this.itemDetailPanel.customDisplayNode.innerHTML = html;

            // Restore scroll positions immediately so Genome Manifest, Syntenic Blocks, and Summary panel never jump back to top
            var restoreSummaryScrolls = function() {
                Object.keys(savedInnerScrolls).forEach(function(boxId) {
                    var newEl = rootNode.querySelector('#' + boxId);
                    if (newEl) newEl.scrollTop = savedInnerScrolls[boxId];
                });
                savedAncestorScrolls.forEach(function(item) {
                    if (item.el) item.el.scrollTop = item.top;
                });
            };
            restoreSummaryScrolls();
            if (window.requestAnimationFrame) {
                window.requestAnimationFrame(restoreSummaryScrolls);
            }
            this.syncGraphStateToTree();
        },
        
        renderGraph: function(gexfXMLData){
            if (!window.startGraphViewer || !window.GexfJS) return;

            var gexf_dom = (new window.DOMParser()).parseFromString(gexfXMLData, "text/xml");

            // ---  EXTRACT SUMMARY JSON ---
            var summaryNode = gexf_dom.querySelector("meta > summary");
            if (summaryNode) {
                try {
                    this.graphSummary = JSON.parse(summaryNode.textContent);
                    if (this.graphSummary && this.graphSummary.contig_map) {
                        this.fetchManifestNames(this.graphSummary.contig_map);
                    }
                } catch(e) {
                    console.error("Error parsing GEXF summary:", e);
                    this.graphSummary = null;
                }
            }

            // --- 2. CREATE SPECIAL HIGHLIGHT FUNCTION ---
            window.clearActivePhenomenon = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.activePhenomenon = null;
                GexfJS.params.activeLocusIndex = -1;
                GexfJS.params.phenomenonLoci = [];
                GexfJS.params.allPhenomDashedEdges = {};
                GexfJS.params.locusSpotlightContigs = {};
                this.savedPhenomenonContext = null;
                this._lastActiveVisitCard = (GexfJS.params.specialtyNodeMarkers && Object.keys(GexfJS.params.specialtyNodeMarkers).length > 0)
                    ? 'specialty'
                    : null;
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.highlightSpecial = lang.hitch(this, function(type, targetValue) {
                if (!window.GexfJS || !GexfJS.params) return;
                
                // Toggle off if the user clicks the already-active phenomenon pill (preserving any active Specialty Genes & Specialty Locus view)
                if (!targetValue && GexfJS.params.activePhenomenon === type) {
                    window.clearActivePhenomenon();
                    return;
                }

                var labelMap = {
                    'superbubbles': 'Bounded Variable Loci (Superbubbles)',
                    'alt_paths': 'Accessory Islands & Indels (Alt Paths)',
                    'tandem_repeats': 'Local / Tandem CNVs',
                    'fragmented_paralogs': 'Fragmented Localized Repeats (Fragmented CNV)',
                    'remote_cnv': 'Remote CNV Clusters',
                    'rearrangements': 'Synteny Breakpoints (Anchor Collisions)',
                    'rearrangement_junctions': 'Rearrangement Junctions (Jump Edges)',
                    'translocation_bridges': 'Translocation & Replicon Bridges',
                    'inversions': 'Inverted Syntenic Blocks',
                    'breaks': 'Repeat Breaks & Scaffolds'
                };
                var hlName = labelMap[type] || (type.charAt(0).toUpperCase() + type.slice(1));
                if (targetValue) hlName = "Block: " + targetValue;
                GexfJS.params.currentHighlightName = hlName;
                GexfJS.params.activePhenomenon = targetValue ? null : type;
                this._lastActiveVisitCard = targetValue ? 'summary_highlight' : 'phenomenon';
                GexfJS.params.activeLocusIndex = -1;
                GexfJS.params.phenomenonLoci = [];
                GexfJS.params.allPhenomDashedEdges = {};
                // Hand single-locus canvas focus over to global view so all loci of the newly selected Graph Annotation are visible (while Specialty Gene rings stay lit)
                GexfJS.params.activeSpecialtyLocusIndex = -1;
                GexfJS.params.specialtySpotlightContigs = {};
                this.savedPhenomenonContext = null;
                
                // Deep clear of ALL highlight states
                GexfJS.params.activeEdges = {};
                GexfJS.params.activeEdgeDirs = {};
                GexfJS.params.referenceEdgeDirs = {};
                GexfJS.params.referenceEdges = {};
                GexfJS.params.locusContigFilter = {};
                GexfJS.params.focusedLocusNodes = {};
                GexfJS.params.locusSpotlightContigs = {};
                GexfJS.params.locusSpotlightActive = false;
                GexfJS.params.locusNodeSpotlight = {};
                GexfJS.params.locusEdgeSpotlight = {};
                GexfJS.params.path_active = false;
                GexfJS.params.pinnedElements = {};
                GexfJS.params.activeNode = -1; 
                GexfJS.params.currentNode = -1;
                GexfJS.params.activeNodes = {};
                GexfJS.params.anchorNodes = {};
                GexfJS.params.cnvNodeBadges = {};
                GexfJS.params.dashedEdges = {};
                GexfJS.params.focusLocusActive = false;
                GexfJS.params.specialtyLocusVisitActive = false;
                GexfJS.params.forceFadeEmptyHighlight = false;
                this._activeHighlightedPathKey = null;
                if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                    this.resetTreeSelectionVisualsOnly();
                }
                
                var hlColor = GexfJS.params.highlightColorOverride || '#d500f9';
                this.rebuildPinnedElements();

                // --- BLOCK MANIFEST SUPPORT ---
                if (type === 'block') {
                    var attrId = GexfJS._node_attr_value['block_name'] || GexfJS._node_attr_value['block_id'] || GexfJS._node_attr_value['block']; 
                    var isCrossBlockSpecial = (targetValue === 'Replicon Bridge' || targetValue === 'Mobile Cassette');
                    var rbNodeSet = {};
                    if (typeof attrId !== 'undefined' && targetValue) {
                        GexfJS.graph.nodeList.forEach(function(node) {
                            var bTokens = (node.attributes && node.attributes[attrId])
                                ? String(node.attributes[attrId]).split(',').map(function(s) { return s.trim(); })
                                : [];
                            if (bTokens.indexOf(targetValue) !== -1) {
                                GexfJS.params.pinnedElements['n_' + node.id] = hlColor;
                                GexfJS.params.activeNodes[node.id] = true;
                                if (isCrossBlockSpecial) {
                                    rbNodeSet[node.id] = true;
                                }
                            }
                        });
                    }
                    var edgeBlockAttrId = GexfJS._edge_attr_value && (GexfJS._edge_attr_value['block_name'] || GexfJS._edge_attr_value['block_id'] || GexfJS._edge_attr_value['block']);
                    if (typeof edgeBlockAttrId !== 'undefined' && targetValue && GexfJS.path_highlights && GexfJS.path_highlights[edgeBlockAttrId]) {
                        var matchingEdges = GexfJS.path_highlights[edgeBlockAttrId][targetValue];
                        if (matchingEdges) {
                            for (var edgeId in matchingEdges) {
                                GexfJS.params.activeEdges[edgeId] = true;
                                GexfJS.params.pinnedElements['e_' + edgeId] = hlColor;
                                if (isCrossBlockSpecial && GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[edgeId]) {
                                    var eObj = GexfJS.graph.edgeLookup[edgeId];
                                    var sNode = GexfJS.graph.nodeList[eObj.source];
                                    var tNode = GexfJS.graph.nodeList[eObj.target];
                                    if (sNode && !rbNodeSet[sNode.id]) {
                                        GexfJS.params.anchorNodes[sNode.id] = true;
                                    }
                                    if (tNode && !rbNodeSet[tNode.id]) {
                                        GexfJS.params.anchorNodes[tNode.id] = true;
                                    }
                                }
                            }
                        }
                    }
                    // Also highlight 1-hop cross-block attachment edges & flanking Block_* anchors for Replicon Bridge / Mobile Cassette nodes
                    if (isCrossBlockSpecial && GexfJS.graph.edgeList) {
                        GexfJS.graph.edgeList.forEach(function(eObj) {
                            var sNode = GexfJS.graph.nodeList[eObj.source];
                            var tNode = GexfJS.graph.nodeList[eObj.target];
                            if (!sNode || !tNode) return;
                            var sIsRb = Boolean(rbNodeSet[sNode.id]);
                            var tIsRb = Boolean(rbNodeSet[tNode.id]);
                            if (sIsRb || tIsRb) {
                                GexfJS.params.activeEdges[eObj.id] = true;
                                GexfJS.params.pinnedElements['e_' + eObj.id] = hlColor;
                                if (sIsRb && !tIsRb) {
                                    GexfJS.params.anchorNodes[tNode.id] = true;
                                    GexfJS.params.dashedEdges[eObj.id] = true;
                                } else if (tIsRb && !sIsRb) {
                                    GexfJS.params.anchorNodes[sNode.id] = true;
                                    GexfJS.params.dashedEdges[eObj.id] = true;
                                }
                            }
                        });
                    }
                    GexfJS.params.path_active = !jQuery.isEmptyObject(GexfJS.params.activeEdges);
                    delete GexfJS.oldParams.zoomLevel;
                    this.showDefaultSummary();
                    return;
                }
                
                var pData = this.getPhenomenonData(type);
                GexfJS.params.allPhenomDashedEdges = jQuery.extend({}, pData.dashedEdges);
                GexfJS.params.phenomenonLoci = pData.loci;
                GexfJS.params.activeLocusIndex = -1;
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            // --- LOCUS STEPPER & NAVIGATION FUNCTIONS ---
            window.selectPhenomenonLocus = lang.hitch(this, function(locusIdx) {
                if (!window.GexfJS || !GexfJS.params || !GexfJS.params.activePhenomenon) return;
                var idx = parseInt(locusIdx, 10);
                if (isNaN(idx)) idx = -1;
                var baseType = GexfJS.params.activePhenomenon;
                // Hand single-locus camera & canvas filter focus over from Specialty Stepper (while keeping all Specialty Gene outer rings lit)
                if (idx >= 0 && typeof GexfJS.params.activeSpecialtyLocusIndex === 'number' && GexfJS.params.activeSpecialtyLocusIndex >= 0) {
                    GexfJS.params.activeSpecialtyLocusIndex = -1;
                    GexfJS.params.specialtySpotlightContigs = {};
                }
                if (GexfJS.params.activeLocusIndex !== idx) {
                    if (idx >= 0 && GexfJS.params.phenomenonLoci && GexfJS.params.phenomenonLoci[idx]) {
                        GexfJS.params.locusSpotlightContigs = this.getDefaultLocusSpotlightContigs(GexfJS.params.phenomenonLoci[idx], baseType);
                    } else {
                        GexfJS.params.locusSpotlightContigs = {};
                    }
                }
                GexfJS.params.activeLocusIndex = idx;
                GexfJS.params.activeRemoteSiteIndex = -1;
                this._lastActiveVisitCard = 'phenomenon';

                var labelMap = {
                    'superbubbles': 'Bounded Variable Loci',
                    'alt_paths': 'Accessory Islands & Indels',
                    'tandem_repeats': 'Local / Tandem CNVs',
                    'fragmented_paralogs': 'Fragmented Localized Repeats',
                    'remote_cnv': 'Remote CNV Clusters',
                    'rearrangements': 'Synteny Breakpoints',
                    'rearrangement_junctions': 'Rearrangement Junctions',
                    'translocation_bridges': 'Translocation & Replicon Bridges',
                    'inversions': 'Inverted Syntenic Blocks',
                    'breaks': 'Repeat Breaks & Scaffolds'
                };
                var baseTitle = labelMap[baseType] || baseType;
                GexfJS.params.currentHighlightName = (idx >= 0) ? (baseTitle + ' (Locus #' + (idx + 1) + ')') : baseTitle;

                this.applyPhenomenonLocusState(idx >= 0);
                this.showDefaultSummary();
            });

            window.focusRemoteSite = lang.hitch(this, function(siteIdx) {
                if (!window.GexfJS || !GexfJS.params || !GexfJS.params.activePhenomenon) return;
                var sIdx = parseInt(siteIdx, 10);
                if (isNaN(sIdx)) sIdx = -1;
                GexfJS.params.activeRemoteSiteIndex = sIdx;
                this.applyPhenomenonLocusState(true);
                this.showDefaultSummary();
            });

            window.stepPhenomenonLocus = lang.hitch(this, function(delta) {
                if (!window.GexfJS || !GexfJS.params || !GexfJS.params.phenomenonLoci) return;
                var loci = GexfJS.params.phenomenonLoci;
                if (loci.length === 0) return;
                var cur = (typeof GexfJS.params.activeLocusIndex === 'number') ? GexfJS.params.activeLocusIndex : -1;
                var nextIdx;
                if (cur === -1) {
                    nextIdx = (delta >= 0) ? 0 : (loci.length - 1);
                } else {
                    nextIdx = (cur + delta + loci.length) % loci.length;
                }
                window.selectPhenomenonLocus(nextIdx);
            });

            window.setLocusFilterMode = lang.hitch(this, function(mode) {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.phenomFilterMode = mode || 'locus';
                GexfJS.params.locusFilterMode = mode || 'locus';
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleLocusContigSpotlight = lang.hitch(this, function(contigId, role, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params || !contigId) return;
                if (!GexfJS.params.locusSpotlightContigs) GexfJS.params.locusSpotlightContigs = {};
                var current = GexfJS.params.locusSpotlightContigs;
                var isMulti = evt && (evt.shiftKey || evt.metaKey || evt.ctrlKey);
                var targetRole = (role === 'reference' || role === 'ref') ? 'reference' : 'event';

                if (current[contigId]) {
                    // Clicking an already-checked contig always unchecks it; unchecking all returns to the default locus view
                    delete current[contigId];
                } else if (isMulti) {
                    current[contigId] = targetRole;
                } else {
                    // Plain-clicking an unchecked contig replaces the active selection in that role (preserving the other role's exemplar)
                    Object.keys(current).forEach(function(k) {
                        if (current[k] === targetRole) delete current[k];
                    });
                    current[contigId] = targetRole;
                }
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleLocusGenomeSpotlight = lang.hitch(this, function(contigCsv, role, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params || !contigCsv) return;
                var cids = String(contigCsv).split(',').map(function(s) { return s.trim(); }).filter(Boolean);
                if (cids.length === 0) return;
                if (!GexfJS.params.locusSpotlightContigs) GexfJS.params.locusSpotlightContigs = {};
                var current = GexfJS.params.locusSpotlightContigs;
                var isMulti = evt && (evt.shiftKey || evt.metaKey || evt.ctrlKey);
                var targetRole = (role === 'reference' || role === 'ref') ? 'reference' : 'event';
                var allAlreadyActive = cids.every(function(c) { return Boolean(current[c]); });

                if (allAlreadyActive) {
                    // Clicking an already-checked genome always unchecks its contigs; unchecking all returns to the default locus view
                    cids.forEach(function(c) { delete current[c]; });
                } else if (isMulti) {
                    cids.forEach(function(c) { current[c] = targetRole; });
                } else {
                    // Plain-clicking an unchecked genome replaces the active selection in that role (preserving the other role's exemplar)
                    Object.keys(current).forEach(function(k) {
                        if (current[k] === targetRole) delete current[k];
                    });
                    cids.forEach(function(c) { current[c] = targetRole; });
                }
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.clearLocusContigSpotlight = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.locusSpotlightContigs = {};
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.inspectNodeFromLocus = lang.hitch(this, function(nodeIndex) {
                if (!window.GexfJS || !GexfJS.params || !GexfJS.graph) return;
                var n = GexfJS.graph.nodeList[nodeIndex];
                if (n && n.coords && n.coords.base) {
                    GexfJS.params.centreX = n.coords.base.x;
                    GexfJS.params.centreY = n.coords.base.y;
                }
                window.displayNode(nodeIndex);
            });

            window.selectFamilyNodes = lang.hitch(this, function(familyId) {
                if (!window.GexfJS || !GexfJS.graph || !familyId) return;
                var famAttrId = (GexfJS._node_attr_value && GexfJS._node_attr_value['family']) ? GexfJS._node_attr_value['family'] : 'family';
                var matched = [];
                GexfJS.graph.nodeList.forEach(function(n, idx) {
                    var nFam = (n.attributes && n.attributes[famAttrId]) ? n.attributes[famAttrId] : n.label;
                    if (String(nFam) === String(familyId)) {
                        matched.push(idx);
                    }
                });
                if (matched.length > 0) {
                    this.multiSelectedNodeIndices = matched;
                    this.applyMultiNodeSelection();
                }
            });

            window.openPhenomenonLocusFromNode = lang.hitch(this, function(type, locusIdx) {
                if (!window.GexfJS || !GexfJS.params || !type) return;
                this.multiSelectedNodeIndices = [];
                this.savedPhenomenonContext = null;
                // Ensure the Graph Annotations accordion is expanded so the Locus Explorer card is immediately visible!
                this.graphAnnotationsExpanded = true;
                GexfJS.params.activePhenomenon = null; // Ensure highlightSpecial activates rather than toggles off
                window.highlightSpecial(type);
                if (typeof locusIdx === 'number' && locusIdx >= 0 && GexfJS.params.phenomenonLoci && locusIdx < GexfJS.params.phenomenonLoci.length) {
                    window.selectPhenomenonLocus(locusIdx);
                }
            });

            window.restorePhenomenonContext = lang.hitch(this, function() {
                if (!this.savedPhenomenonContext || !window.GexfJS || !GexfJS.params) {
                    window.displayNode(-1);
                    return;
                }
                var ctx = this.savedPhenomenonContext;
                this.savedPhenomenonContext = null;
                this.multiSelectedNodeIndices = [];
                this.selection = [];
                if (this.selectionActionBar) {
                    this.selectionActionBar.set("selection", []);
                }
                if (ctx.isSpecialtyFocus) {
                    this.specialtySectionExpanded = true;
                    this.specialtyCardCollapsed = false;
                }
                if (ctx.type) {
                    this.graphAnnotationsExpanded = true;
                    GexfJS.params.activePhenomenon = null; // Ensure highlightSpecial doesn't toggle off
                    window.highlightSpecial(ctx.type);
                } else {
                    GexfJS.params.currentNode = -1;
                    GexfJS.params.activeNode = -1;
                }
                if (ctx.isSpecialtyFocus && typeof ctx.specialtyLocusIndex === 'number' && ctx.specialtyLocusIndex >= 0) {
                    if (ctx.specialtySpotlightContigs) {
                        GexfJS.params.activeSpecialtyLocusIndex = ctx.specialtyLocusIndex;
                        GexfJS.params.specialtySpotlightContigs = jQuery.extend({}, ctx.specialtySpotlightContigs);
                    }
                    window.selectSpecialtyLocus(ctx.specialtyLocusIndex);
                } else if (ctx.type && typeof ctx.locusIndex === 'number' && ctx.locusIndex >= 0) {
                    if (ctx.spotlightContigs) {
                        GexfJS.params.activeLocusIndex = ctx.locusIndex;
                        GexfJS.params.locusSpotlightContigs = jQuery.extend({}, ctx.spotlightContigs);
                    }
                    window.selectPhenomenonLocus(ctx.locusIndex);
                } else {
                    this.applyPhenomenonLocusState(false);
                    this.showDefaultSummary();
                }
            });

            var originalDisplayNode = window.displayNode;
            this.multiSelectedNodeIndices = [];
            
            window.displayNode = lang.hitch(this, function(nodeIndex, recentre) {
                if (typeof nodeIndex === 'string') {
                    var pIdx = parseInt(nodeIndex, 10);
                    nodeIndex = isNaN(pIdx) ? -1 : pIdx;
                }
                if (originalDisplayNode) originalDisplayNode(nodeIndex, recentre);

                // --- START FIX 1: Check for Deselect & Clean Up ---
                if (nodeIndex === -1 || typeof nodeIndex === 'undefined') {
                    this.multiSelectedNodeIndices = [];
                    this.selection = [];
                    if (this.selectionActionBar) {
                        this.selectionActionBar.set("selection", []);
                    }
                    this.savedPhenomenonContext = null;
                    if (window.GexfJS && GexfJS.params) {
                        // Ensure all temporary highlight arrays are wiped
                        GexfJS.params.activeEdges = {};
                        GexfJS.params.activeEdgeDirs = {};
                        GexfJS.params.referenceEdgeDirs = {};
                        GexfJS.params.referenceEdges = {};
                        GexfJS.params.locusContigFilter = {};
                        GexfJS.params.focusedLocusNodes = {};
                        GexfJS.params.locusSpotlightContigs = {};
                        GexfJS.params.specialtySpotlightContigs = {};
                        GexfJS.params.locusSpotlightActive = false;
                        GexfJS.params.locusNodeSpotlight = {};
                        GexfJS.params.locusEdgeSpotlight = {};
                        GexfJS.params.activeNodes = {};
                        GexfJS.params.anchorNodes = {};
                        GexfJS.params.cnvNodeBadges = {};
                        GexfJS.params.dashedEdges = {};
                        GexfJS.params.focusLocusActive = false;
                        GexfJS.params.specialtyLocusVisitActive = false;
                        GexfJS.params.path_active = false;
                        GexfJS.params.forceFadeEmptyHighlight = false;
                        this._activeHighlightedPathKey = null;
                        GexfJS.params.activePhenomenon = null;
                        GexfJS.params.activeLocusIndex = -1;
                        GexfJS.params.phenomenonLoci = [];
                        GexfJS.params.activeSpecialtyLocusIndex = -1;
                        this._lastActiveVisitCard = (GexfJS.params.specialtyNodeMarkers && Object.keys(GexfJS.params.specialtyNodeMarkers).length > 0)
                            ? 'specialty'
                            : null;
                        if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                            this.resetTreeSelectionVisualsOnly();
                        }
                        
                        // CRITICAL: Wipe temporary pins and restore only persistent user pins
                        this.rebuildPinnedElements(); 
                    }
                    this.syncSelectToolbarUI();
                    this.showDefaultSummary();
                    return;
                }

                var node = GexfJS.graph.nodeList[nodeIndex];
                if (!node) return;

                this.multiSelectedNodeIndices = [nodeIndex];
                this.syncSelectToolbarUI();
                
                // Save active phenomenon &/or focused specialty locus context so the user can return to their exact locus after inspecting a gene
                var hasFocusedSpecLocus = (typeof GexfJS.params.activeSpecialtyLocusIndex === 'number' && GexfJS.params.activeSpecialtyLocusIndex >= 0);
                if (GexfJS.params.activePhenomenon || hasFocusedSpecLocus) {
                    this.savedPhenomenonContext = {
                        type: GexfJS.params.activePhenomenon || null,
                        locusIndex: (typeof GexfJS.params.activeLocusIndex === 'number') ? GexfJS.params.activeLocusIndex : -1,
                        highlightName: hasFocusedSpecLocus
                            ? ('Specialty Genes (Locus #' + (GexfJS.params.activeSpecialtyLocusIndex + 1) + ')')
                            : GexfJS.params.currentHighlightName,
                        spotlightContigs: jQuery.extend({}, GexfJS.params.locusSpotlightContigs || {}),
                        isSpecialtyFocus: hasFocusedSpecLocus,
                        specialtyLocusIndex: hasFocusedSpecLocus ? GexfJS.params.activeSpecialtyLocusIndex : -1,
                        specialtySpotlightContigs: jQuery.extend({}, GexfJS.params.specialtySpotlightContigs || {})
                    };
                }

                GexfJS.params.activePhenomenon = null;
                GexfJS.params.activeSpecialtyLocusIndex = -1;
                GexfJS.params.focusLocusActive = false;
                GexfJS.params.specialtyLocusVisitActive = false;
                GexfJS.params.forceFadeEmptyHighlight = false;
                this._activeHighlightedPathKey = null;
                if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                    this.resetTreeSelectionVisualsOnly();
                }
                GexfJS.params.activeEdges = {};
                GexfJS.params.activeEdgeDirs = {};
                GexfJS.params.referenceEdgeDirs = {};
                GexfJS.params.activeNodes = {};
                GexfJS.params.anchorNodes = {};
                GexfJS.params.dashedEdges = {};
                GexfJS.params.path_active = false;
                GexfJS.params.focusedLocusNodes = {};
                GexfJS.params.cnvNodeBadges = {};
                GexfJS.params.referenceEdges = {};
                GexfJS.params.locusContigFilter = {};
                GexfJS.params.locusSpotlightContigs = {};
                GexfJS.params.specialtySpotlightContigs = {};
                GexfJS.params.locusSpotlightActive = false;
                GexfJS.params.locusNodeSpotlight = {};
                GexfJS.params.locusEdgeSpotlight = {};
                GexfJS.params.currentHighlightName = "Node: " + (node.label || node.id);
                this.rebuildPinnedElements();

                // 1. Extract the raw Feature Mapping (JSON) to preserve hierarchy
                var featureAttrIndex = GexfJS._node_attr_value ? GexfJS._node_attr_value["features"] : null;
                var featureMap = null;
                var targetIds = [];

                if (featureAttrIndex !== null && typeof featureAttrIndex !== 'undefined' && node.attributes[featureAttrIndex]) {
                    try {
                        var rawJson = node.attributes[featureAttrIndex].replace(/""/g, '"');
                        featureMap = JSON.parse(rawJson);
                        
                        // Flatten to get IDs for API query
                        Object.keys(featureMap).forEach(function(genomeId) {
                            var contigs = featureMap[genomeId];
                            //if it is "info" go to the next genomeId
                            if (genomeId === "info") return;
                            Object.keys(contigs).forEach(function(contigId) {
                                var features = contigs[contigId];
                                features.forEach(function(fid) {
                                    targetIds.push(fid);
                                });
                            });
                        });
                    } catch (e) {
                        console.error("Error parsing features JSON:", e);
                    }
                }

                // 2. Pass the full NODE object (added as 3rd arg)
                if (targetIds.length > 0) {
                    this.onGraphSelection(targetIds, featureMap, node);
                } else if (node.label) {
                    this.onGraphSelection([node.label], null, node);
                }
            });

            window.setGexfSelectMode = lang.hitch(this, function(isActive, button) {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.boxSelectMode = Boolean(isActive);
                if (!isActive) {
                    GexfJS.spacePanActive = false;
                    GexfJS.boxSelecting = false;
                    GexfJS.brushSelecting = false;
                    GexfJS.selectionBox = null;
                    GexfJS.brushHitMap = null;
                    GexfJS.brushHitList = null;
                }
                this.syncSelectToolbarUI(button);
            });

            window.setGexfSelectTool = lang.hitch(this, function(toolName) {
                if (!window.GexfJS || !GexfJS.params) return;
                var validTool = (toolName === "brush" || toolName === "strand") ? toolName : "box";
                this.customSelectTool = validTool;
                GexfJS.params.selectTool = validTool;
                GexfJS.params.boxSelectMode = true;
                this.syncSelectToolbarUI();
            });

            window.toggleGexfBrushErase = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.brushEraseMode = !GexfJS.params.brushEraseMode;
                this.syncSelectToolbarUI();
            });

            window.setGexfBrushRadius = lang.hitch(this, function(val) {
                if (!window.GexfJS || !GexfJS.params) return;
                var r = Math.max(6, Math.min(80, parseInt(val, 10) || 22));
                this.customBrushRadius = r;
                GexfJS.params.brushRadius = r;
                this.syncSelectToolbarUI();
            });

            window.onModifyNodeSelection = lang.hitch(this, function(incomingIndices, mode) {
                if (!window.GexfJS || !GexfJS.graph) return;
                var op = mode || "replace";
                var rawIncoming = Array.isArray(incomingIndices) ? incomingIndices : [];
                var maxLen = GexfJS.graph.nodeList ? GexfJS.graph.nodeList.length : 0;
                var incoming = [];
                var inSet = {};
                for (var i = 0; i < rawIncoming.length; i++) {
                    var idx = rawIncoming[i];
                    if (typeof idx === "number" && idx >= 0 && idx < maxLen && !inSet[idx]) {
                        inSet[idx] = true;
                        incoming.push(idx);
                    }
                }

                var current = Array.isArray(this.multiSelectedNodeIndices) ? this.multiSelectedNodeIndices.slice() : [];
                if (op !== "replace" && current.length === 0 && typeof GexfJS.params.currentNode === "number" && GexfJS.params.currentNode >= 0) {
                    current.push(GexfJS.params.currentNode);
                }
                var wasEmpty = (current.length === 0);

                if (op === "replace") {
                    current = incoming.slice();
                } else if (op === "add") {
                    var curSetAdd = {};
                    current.forEach(function(cIdx) { curSetAdd[cIdx] = true; });
                    incoming.forEach(function(nIdx) {
                        if (!curSetAdd[nIdx]) {
                            curSetAdd[nIdx] = true;
                            current.push(nIdx);
                        }
                    });
                } else if (op === "subtract") {
                    if (incoming.length > 0 && current.length > 0) {
                        current = current.filter(function(cIdx) { return !inSet[cIdx]; });
                    }
                } else if (op === "toggle") {
                    if (incoming.length > 0) {
                        var curSetTog = {};
                        current.forEach(function(cIdx) { curSetTog[cIdx] = true; });
                        var allPresent = incoming.every(function(nIdx) { return Boolean(curSetTog[nIdx]); });
                        if (allPresent) {
                            current = current.filter(function(cIdx) { return !inSet[cIdx]; });
                        } else {
                            incoming.forEach(function(nIdx) {
                                if (!curSetTog[nIdx]) {
                                    curSetTog[nIdx] = true;
                                    current.push(nIdx);
                                }
                            });
                        }
                    }
                }

                this.multiSelectedNodeIndices = current;
                if (current.length === 0) {
                    if (op === "replace" || !wasEmpty) {
                        window.displayNode(-1);
                    } else {
                        this.syncSelectToolbarUI();
                    }
                } else {
                    this.applyMultiNodeSelection();
                }
            });

            window.onBoxSelectNodes = lang.hitch(this, function(boxedIndices, isAdditive) {
                if (window.onModifyNodeSelection) {
                    window.onModifyNodeSelection(boxedIndices, isAdditive ? "add" : "replace");
                }
            });

            window.onAdditiveNodeClick = lang.hitch(this, function(nodeIndex) {
                if (!window.GexfJS || !GexfJS.graph || typeof nodeIndex !== 'number' || nodeIndex < 0) return;
                var current = Array.isArray(this.multiSelectedNodeIndices) ? this.multiSelectedNodeIndices.slice() : [];
                if (current.length === 0 && typeof GexfJS.params.currentNode === 'number' && GexfJS.params.currentNode >= 0) {
                    current.push(GexfJS.params.currentNode);
                }
                var existingPos = current.indexOf(nodeIndex);
                if (existingPos !== -1) {
                    current.splice(existingPos, 1);
                } else {
                    current.push(nodeIndex);
                }
                this.multiSelectedNodeIndices = current;
                if (current.length === 0) {
                    window.displayNode(-1);
                } else if (current.length === 1) {
                    window.displayNode(current[0]);
                } else {
                    this.applyMultiNodeSelection();
                }
            });

            window.removeNodeFromSelection = lang.hitch(this, function(nodeIndex) {
                if (!Array.isArray(this.multiSelectedNodeIndices)) return;
                var pos = this.multiSelectedNodeIndices.indexOf(nodeIndex);
                if (pos !== -1) {
                    this.multiSelectedNodeIndices.splice(pos, 1);
                }
                if (this.multiSelectedNodeIndices.length === 0) {
                    window.displayNode(-1);
                } else if (this.multiSelectedNodeIndices.length === 1) {
                    window.displayNode(this.multiSelectedNodeIndices[0]);
                } else {
                    this.applyMultiNodeSelection();
                }
            });

            var initShowLabels = true;
            var initLabelLayout = "stagger";
            var initLabelLeaders = true;
            var initLabelSize = 0.6;
            var initLabelThresh = 12;
            if (this.labelMenuDiv) {
                var tEl = this.labelMenuDiv.querySelector('#gexfLabelToggle');
                var layEl = this.labelMenuDiv.querySelector('#gexfLabelLayout');
                var ldrEl = this.labelMenuDiv.querySelector('#gexfLabelLeaders');
                var sEl = this.labelMenuDiv.querySelector('#gexfLabelSize');
                var thEl = this.labelMenuDiv.querySelector('#gexfLabelThreshold');
                if (tEl) initShowLabels = Boolean(tEl.checked);
                if (layEl && layEl.value) initLabelLayout = layEl.value;
                if (ldrEl) initLabelLeaders = Boolean(ldrEl.checked);
                if (sEl && !isNaN(parseFloat(sEl.value))) initLabelSize = parseFloat(sEl.value);
                if (thEl && !isNaN(parseFloat(thEl.value))) initLabelThresh = parseFloat(thEl.value);
            }

            var graph_params = {
                showEdges : true,
                showEdgeArrows : (this.customEdgeArrows !== false),
                zoomLevel : 0,
                edgeWidthFactor : 10,
                defaultEdgeWidth : this.customEdgeWidth || 1.0,
                pathAttr : "sequences",
                colorNodeAttr : "diversity",
                nodeSizeFactor : 2,
                patric_on: true,
                language: false,
                textDisplayThreshold: initLabelThresh,
                showNodeLabels: initShowLabels,
                labelLayoutMode: initLabelLayout,
                showLabelLeaders: initLabelLeaders,
                labelSizeFactor: initLabelSize
            };
            setParams(graph_params);
            this.updateLabelButtonState();

            var originalSetInterval = window.setInterval;
            window.setInterval = function() { return 999; }; 

            // Initialize persistent pin and filter storage (reset userPins per loaded graph so previous graph pins never leak;
            // default to Core Conservation Heatmap until pins are created or auto-pinned below)
            GexfJS.params.userPins = {};
            GexfJS.params.pinsMuted = true;
            GexfJS.params.muteDefaultColors = false;
            GexfJS.params.highlightColorOverride = this.customHlColor || null;
            GexfJS.params.edgeColorOverride = this.customEdgeColor || null;
            GexfJS.params.heatmapEdges = (this.customHeatmapEdges !== false) && !this.customEdgeColor;
            GexfJS.params.showEdgeArrows = (this.customEdgeArrows !== false);
            GexfJS.params.hideCrossRepliconEdges = Boolean(this.customHideCrossEdges);
            GexfJS.params.labelColorOverride = this.customLblColor || null;
            GexfJS.params.defaultEdgeWidth = this.customEdgeWidth || 1.0;
            if (this.customBgColor) {
                var zcInit = document.getElementById('zonecentre');
                var ocInit = document.getElementById('overviewzone');
                if (zcInit) { domClass.remove(zcInit, 'gradient'); domStyle.set(zcInit, 'background', this.customBgColor); }
                if (ocInit) { domClass.remove(ocInit, 'gradient'); domStyle.set(ocInit, 'background', this.customBgColor); }
            }
            GexfJS.params.currentHighlightName = "Selection";
            GexfJS.params.activePhenomenon = null;
            GexfJS.params.activeLocusIndex = -1;
            GexfJS.params.phenomenonLoci = [];
            GexfJS.params.anchorNodes = {};
            GexfJS.params.cnvNodeBadges = {};
            GexfJS.params.dashedEdges = {};
            GexfJS.params.referenceEdges = {};
            GexfJS.params.locusContigFilter = {};
            GexfJS.params.focusedLocusNodes = {};
            GexfJS.params.locusSpotlightContigs = {};
            GexfJS.params.locusSpotlightActive = false;
            GexfJS.params.locusNodeSpotlight = {};
            GexfJS.params.locusEdgeSpotlight = {};
            if (!GexfJS.params.locusFilterMode) GexfJS.params.locusFilterMode = 'locus';
            if (!GexfJS.params.phenomFilterMode) GexfJS.params.phenomFilterMode = GexfJS.params.locusFilterMode;
            if (!GexfJS.params.specialtyFilterMode) GexfJS.params.specialtyFilterMode = 'locus';
            GexfJS.params.focusLocusActive = false;
            GexfJS.params.specialtyLocusVisitActive = false;
            GexfJS.params.forceFadeEmptyHighlight = false;
            this._activeHighlightedPathKey = null;
            GexfJS.params.boxSelectMode = false;
            GexfJS.params.selectTool = this.customSelectTool || "box";
            GexfJS.params.brushRadius = this.customBrushRadius || 22;
            GexfJS.params.brushEraseMode = false;
            GexfJS.spacePanActive = false;
            GexfJS.altKeyHeld = false;
            this.savedPhenomenonContext = null;
            GexfJS.params.activeGenomeFilter = {};
            GexfJS.params.activeGenomeGroupFilter = null;
            GexfJS.params.activeContigFilter = {};
            GexfJS.params.activeBlockFilter = {};
            GexfJS.params.activePinFilter = {};
            GexfJS.params.minConservationPct = 0;
            GexfJS.params.activeSpecialtyCategories = {};
            GexfJS.params.specialtyNodeMarkers = {};
            GexfJS.params.specialtyLoci = [];
            GexfJS.params.activeSpecialtyLocusIndex = -1;
            GexfJS.params.specialtySpotlightContigs = {};
            GexfJS.params.specialtyFadeActive = (this.customSpecialtyFade !== false);
            this.expandedGenomes = {};
            this.guideExpanded = false;
            this.specialtySectionExpanded = false;
            this.specialtyCardCollapsed = false;
            this.graphAnnotationsExpanded = false;

            // Preserve <details> open state for Specialty Genes, Graph Annotations, Guide, and Genome Manifest across re-renders
            window.onSpecialtyDetailsToggle = lang.hitch(this, function(isOpen) {
                this.specialtySectionExpanded = Boolean(isOpen);
            });
            window.onGraphAnnotationsDetailsToggle = lang.hitch(this, function(isOpen) {
                this.graphAnnotationsExpanded = Boolean(isOpen);
            });
            window.onGuideDetailsToggle = lang.hitch(this, function(isOpen) {
                this.guideExpanded = Boolean(isOpen);
            });
            window.onGenomeDetailsToggle = lang.hitch(this, function(genomeId, isOpen) {
                this.expandedGenomes = this.expandedGenomes || {};
                this.expandedGenomes[genomeId] = Boolean(isOpen);
            });

            // Specialty Gene Marker Toggles & Collapsible In-Section Specialty Locus Explorer Callbacks
            window.toggleSpecialtyCategory = lang.hitch(this, function(propName, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params || !propName) return;
                if (!GexfJS.params.activeSpecialtyCategories) GexfJS.params.activeSpecialtyCategories = {};
                if (GexfJS.params.activeSpecialtyCategories[propName]) {
                    delete GexfJS.params.activeSpecialtyCategories[propName];
                } else {
                    GexfJS.params.activeSpecialtyCategories[propName] = true;
                }
                this.rebuildSpecialtyNodeMarkers();
                var hasAnySpecAfterToggle = Boolean(GexfJS.params.specialtyNodeMarkers && Object.keys(GexfJS.params.specialtyNodeMarkers).length > 0);
                this._lastActiveVisitCard = hasAnySpecAfterToggle
                    ? 'specialty'
                    : (GexfJS.params.activePhenomenon ? 'phenomenon' : null);
                var isSummaryView = Boolean(
                    GexfJS.params.currentNode === -1 &&
                    (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                );
                if (isSummaryView) {
                    this.applyPhenomenonLocusState(false);
                    if (this.itemDetailPanel && this.itemDetailPanel.customDisplayNode) {
                        this.showDefaultSummary();
                    }
                } else if (GexfJS.params.currentNode !== -1 && GexfJS.graph && GexfJS.graph.nodeList[GexfJS.params.currentNode]) {
                    var curN = GexfJS.graph.nodeList[GexfJS.params.currentNode];
                    this.updateSelection(this.selection, curN.featureMap, curN, false, false);
                }
            });

            window.selectAllPresentSpecialtyCategories = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params || !this.specialtyGeneData || !this.specialtyGeneData.byCategory) return;
                if (!GexfJS.params.activeSpecialtyCategories) GexfJS.params.activeSpecialtyCategories = {};
                var byCat = this.specialtyGeneData.byCategory;
                Object.keys(byCat).forEach(function(prop) {
                    if (byCat[prop] && byCat[prop].nodes && Object.keys(byCat[prop].nodes).length > 0) {
                        GexfJS.params.activeSpecialtyCategories[prop] = true;
                    }
                });
                this.rebuildSpecialtyNodeMarkers();
                this._lastActiveVisitCard = 'specialty';
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleSpecialtyCardCollapse = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                this.specialtyCardCollapsed = !this.specialtyCardCollapsed;
                this.showDefaultSummary();
            });

            window.selectSpecialtyLocus = lang.hitch(this, function(locusIdx) {
                if (!window.GexfJS || !GexfJS.params) return;
                var idx = parseInt(locusIdx, 10);
                if (isNaN(idx)) idx = -1;
                var sLoci = GexfJS.params.specialtyLoci || [];
                if (idx >= sLoci.length) idx = -1;

                // Hand single-locus camera & canvas filter focus over from Graph Annotation Stepper (while keeping Graph Annotation colors active on the graph!)
                if (idx >= 0 && typeof GexfJS.params.activeLocusIndex === 'number' && GexfJS.params.activeLocusIndex >= 0) {
                    GexfJS.params.activeLocusIndex = -1;
                    GexfJS.params.locusSpotlightContigs = {};
                }
                if (GexfJS.params.activeSpecialtyLocusIndex !== idx) {
                    GexfJS.params.specialtySpotlightContigs = {};
                }
                GexfJS.params.activeSpecialtyLocusIndex = idx;
                this._lastActiveVisitCard = 'specialty';
                if (idx >= 0 && sLoci[idx]) {
                    GexfJS.params.currentHighlightName = 'Specialty Locus #' + (idx + 1) + (sLoci[idx].catBadge ? ' [' + sLoci[idx].catBadge + ']' : '');
                } else if (!GexfJS.params.activePhenomenon) {
                    GexfJS.params.currentHighlightName = 'Specialty Genes';
                }
                this.applyPhenomenonLocusState(idx >= 0);
                this.showDefaultSummary();
            });

            window.stepSpecialtyLocus = lang.hitch(this, function(delta) {
                if (!window.GexfJS || !GexfJS.params || !Array.isArray(GexfJS.params.specialtyLoci)) return;
                var sLoci = GexfJS.params.specialtyLoci;
                if (sLoci.length === 0) return;
                var cur = (typeof GexfJS.params.activeSpecialtyLocusIndex === 'number') ? GexfJS.params.activeSpecialtyLocusIndex : -1;
                var nextIdx = (cur === -1)
                    ? ((delta >= 0) ? 0 : (sLoci.length - 1))
                    : ((cur + delta + sLoci.length) % sLoci.length);
                window.selectSpecialtyLocus(nextIdx);
            });

            window.setSpecialtyFilterMode = lang.hitch(this, function(mode) {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.specialtyFilterMode = mode || 'locus';
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleSpecialtyContigSpotlight = lang.hitch(this, function(contigId, role, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params || !contigId) return;
                if (!GexfJS.params.specialtySpotlightContigs) GexfJS.params.specialtySpotlightContigs = {};
                var current = GexfJS.params.specialtySpotlightContigs;
                var isMulti = evt && (evt.shiftKey || evt.metaKey || evt.ctrlKey);
                var targetRole = (role === 'reference' || role === 'ref') ? 'reference' : 'event';

                if (current[contigId]) {
                    delete current[contigId];
                } else if (isMulti) {
                    current[contigId] = targetRole;
                } else {
                    Object.keys(current).forEach(function(k) {
                        if (current[k] === targetRole) delete current[k];
                    });
                    current[contigId] = targetRole;
                }
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleSpecialtyGenomeSpotlight = lang.hitch(this, function(contigCsv, role, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params || !contigCsv) return;
                var cids = String(contigCsv).split(',').map(function(s) { return s.trim(); }).filter(Boolean);
                if (cids.length === 0) return;
                if (!GexfJS.params.specialtySpotlightContigs) GexfJS.params.specialtySpotlightContigs = {};
                var current = GexfJS.params.specialtySpotlightContigs;
                var isMulti = evt && (evt.shiftKey || evt.metaKey || evt.ctrlKey);
                var targetRole = (role === 'reference' || role === 'ref') ? 'reference' : 'event';
                var allAlreadyActive = cids.every(function(c) { return Boolean(current[c]); });

                if (allAlreadyActive) {
                    cids.forEach(function(c) { delete current[c]; });
                } else if (isMulti) {
                    cids.forEach(function(c) { current[c] = targetRole; });
                } else {
                    Object.keys(current).forEach(function(k) {
                        if (current[k] === targetRole) delete current[k];
                    });
                    cids.forEach(function(c) { current[c] = targetRole; });
                }
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.clearSpecialtyContigSpotlight = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.specialtySpotlightContigs = {};
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.clearSpecialtyMarkers = lang.hitch(this, function(evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.activeSpecialtyCategories = {};
                this.rebuildSpecialtyNodeMarkers();
                this._lastActiveVisitCard = GexfJS.params.activePhenomenon ? 'phenomenon' : null;
                this.applyPhenomenonLocusState(false);
                this.showDefaultSummary();
            });

            window.toggleSpecialtyFade = lang.hitch(this, function(isChecked, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                var enabled = Boolean(isChecked);
                this.customSpecialtyFade = enabled;
                GexfJS.params.specialtyFadeActive = enabled;
                if (this.visualsMenuDiv) {
                    var smEl = this.visualsMenuDiv.querySelector('#gexfSpecMaskToggle');
                    if (smEl) smEl.checked = enabled;
                }
                if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                var isSummaryView = Boolean(
                    GexfJS.params.currentNode === -1 &&
                    (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                );
                if (isSummaryView && this.itemDetailPanel && this.itemDetailPanel.customDisplayNode) {
                    this.showDefaultSummary();
                }
            });

            window.toggleConservationThreshold = lang.hitch(this, function(pctVal, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                var parsed = parseFloat(pctVal);
                var target = (!isNaN(parsed) && parsed > 0) ? parsed : 0;
                if (target > 0 && GexfJS.params.minConservationPct === target) {
                    GexfJS.params.minConservationPct = 0;
                } else {
                    GexfJS.params.minConservationPct = target;
                }
                if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.selectSpecialtyNodesInActionBar = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params || !GexfJS.params.specialtyNodeMarkers || !this.specialtyGeneData) return;
                var nids = Object.keys(GexfJS.params.specialtyNodeMarkers);
                var indices = [];
                nids.forEach(lang.hitch(this, function(nid) {
                    var entry = this.specialtyGeneData.byNodeId && this.specialtyGeneData.byNodeId[nid];
                    if (entry && typeof entry.nodeIndex === 'number' && indices.indexOf(entry.nodeIndex) === -1) {
                        indices.push(entry.nodeIndex);
                    }
                }));
                if (indices.length > 0) {
                    this.multiSelectedNodeIndices = indices;
                    this.applyMultiNodeSelection();
                }
            });

            // Global Eyeball Filter Toggles for Syntenic Blocks & Genome Manifest
            window.toggleBlockFilter = lang.hitch(this, function(blockName, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                if (!GexfJS.params.activeBlockFilter) GexfJS.params.activeBlockFilter = {};
                if (GexfJS.params.activeBlockFilter[blockName]) {
                    delete GexfJS.params.activeBlockFilter[blockName];
                } else {
                    GexfJS.params.activeBlockFilter[blockName] = true;
                }
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.resetBlockFilter = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.activeBlockFilter = {};
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.toggleGenomeFilter = lang.hitch(this, function(genomeId, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                if (!GexfJS.params.activeGenomeFilter) GexfJS.params.activeGenomeFilter = {};
                GexfJS.params.activeGenomeGroupFilter = null;
                if (!this._applyingTreeAction && this._treeClickMode === 'filter') {
                    this.resetTreeSelectionVisualsOnly();
                }
                if (GexfJS.params.activeGenomeFilter[genomeId]) {
                    delete GexfJS.params.activeGenomeFilter[genomeId];
                } else {
                    GexfJS.params.activeGenomeFilter[genomeId] = true;
                }
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.toggleContigFilter = lang.hitch(this, function(contigId, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                if (!GexfJS.params.activeContigFilter) GexfJS.params.activeContigFilter = {};
                if (GexfJS.params.activeContigFilter[contigId]) {
                    delete GexfJS.params.activeContigFilter[contigId];
                } else {
                    GexfJS.params.activeContigFilter[contigId] = true;
                }
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.resetManifestFilter = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.activeGenomeFilter = {};
                GexfJS.params.activeGenomeGroupFilter = null;
                GexfJS.params.activeContigFilter = {};
                if (!this._applyingTreeAction && this._treeClickMode === 'filter') {
                    this.resetTreeSelectionVisualsOnly();
                }
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.togglePinFilter = lang.hitch(this, function(pinName, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params) return;
                if (!GexfJS.params.activePinFilter) GexfJS.params.activePinFilter = {};
                if (GexfJS.params.activePinFilter[pinName]) {
                    delete GexfJS.params.activePinFilter[pinName];
                } else {
                    GexfJS.params.activePinFilter[pinName] = true;
                }
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            window.resetPinFilter = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                GexfJS.params.activePinFilter = {};
                delete GexfJS.oldParams.zoomLevel;
                this.showDefaultSummary();
            });

            // Mutually exclusive Color-Layer Toggle: Pinned Manifest vs. Core Conservation Heatmap
            window.toggleMutePins = lang.hitch(this, function() {
                if (window.GexfJS && GexfJS.params) {
                    var hasPins = Boolean(GexfJS.params.userPins && Object.keys(GexfJS.params.userPins).length > 0);
                    var nextMode = (!hasPins || !GexfJS.params.pinsMuted) ? 'conservation' : 'pins';
                    this.setActiveColorLayer(nextMode);
                    this.showDefaultSummary();
                }
            });

            window.toggleMuteDefaultColors = lang.hitch(this, function() {
                if (window.GexfJS && GexfJS.params) {
                    var hasPins = Boolean(GexfJS.params.userPins && Object.keys(GexfJS.params.userPins).length > 0);
                    if (!hasPins) {
                        this.setActiveColorLayer('conservation');
                    } else {
                        var nextMode = GexfJS.params.muteDefaultColors ? 'conservation' : 'pins';
                        this.setActiveColorLayer(nextMode);
                    }
                    this.showDefaultSummary();
                }
            });

            // Global function to Remove a Pin (falls back to Core Conservation Heatmap when last pin is removed)
            window.removePin = lang.hitch(this, function(pinName) {
                if (window.GexfJS && GexfJS.params && GexfJS.params.userPins) {
                    delete GexfJS.params.userPins[pinName];
                    if (GexfJS.params.activePinFilter && GexfJS.params.activePinFilter[pinName]) {
                        delete GexfJS.params.activePinFilter[pinName];
                    }
                    var stillHasPins = Object.keys(GexfJS.params.userPins).length > 0;
                    if (!stillHasPins) {
                        GexfJS.params.activePinFilter = {};
                        this.setActiveColorLayer('conservation');
                    } else {
                        this.rebuildPinnedElements();
                    }
                    this.showDefaultSummary();
                }
            });

            // Global function to open the changeable color interface when clicking a Pinned Manifest color square
            window.openPinColorMenu = lang.hitch(this, function(pinName, anchorEl, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();
                if (!window.GexfJS || !GexfJS.params || !GexfJS.params.userPins || !GexfJS.params.userPins[pinName] || !this.colorMenu) return;
                this._editingPinName = pinName;
                var pinObj = GexfJS.params.userPins[pinName];
                var targetAround = anchorEl || (this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.ColorSelection && this.selectionActionBar._actions.ColorSelection.button);
                if (!targetAround) return;
                popup.open({
                    popup: this.colorMenu,
                    around: targetAround,
                    orient: ["below", "above", "before-centered"]
                });
                if (this.colorMenuDiv) {
                    var nameInput = this.colorMenuDiv.querySelector("#gexfPinNameInput");
                    if (nameInput) {
                        nameInput.value = pinName;
                    }
                    var colorPicker = this.colorMenuDiv.querySelector("#gexfColorPicker");
                    if (colorPicker && pinObj.color) {
                        colorPicker.value = pinObj.color;
                    }
                }
            });

            // Global wrapper for displayPath that captures the Name, supports clean 2nd-click toggle OFF, and preserves Node Details & Manifest scroll state
            window.doHighlightPath = lang.hitch(this, function(eid, pstr, pattr, name, evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt && evt.preventDefault) evt.preventDefault();

                var pathKey = (typeof pstr !== 'undefined' && pstr !== null)
                    ? (String(pattr || '') + '|' + String(pstr))
                    : ('eid|' + String(eid || ''));
                var isTogglingOff = Boolean(
                    window.GexfJS &&
                    GexfJS.params &&
                    GexfJS.params.path_active &&
                    this._activeHighlightedPathKey === pathKey
                );

                var isSummaryView = Boolean(
                    window.GexfJS &&
                    GexfJS.params &&
                    GexfJS.params.currentNode === -1 &&
                    (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                );

                if (isTogglingOff) {
                    this._activeHighlightedPathKey = null;
                    if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                        this.resetTreeSelectionVisualsOnly();
                    }
                    if (!isSummaryView) {
                        window.clearNodePathHighlight();
                        return;
                    }
                    GexfJS.params.activeEdges = {};
                    GexfJS.params.activeEdgeDirs = {};
                    GexfJS.params.referenceEdgeDirs = {};
                    GexfJS.params.activeNodes = {};
                    GexfJS.params.path_active = false;
                    GexfJS.params.forceFadeEmptyHighlight = false;
                    GexfJS.params.currentHighlightName = "Selection";
                    this.rebuildPinnedElements();
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                    if (this.itemDetailPanel && this.itemDetailPanel.customDisplayNode) {
                        this.showDefaultSummary();
                    }
                    return;
                }

                this._activeHighlightedPathKey = pathKey;
                if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                    this.resetTreeSelectionVisualsOnly();
                }
                if (window.GexfJS && GexfJS.params) {
                    GexfJS.params.forceFadeEmptyHighlight = false;
                    GexfJS.params.currentHighlightName = name || pstr;
                    // Clear any leftover locus/block anchor rings or temporary pins so only nodes on the selected sequence path stay highlighted
                    GexfJS.params.anchorNodes = {};
                    GexfJS.params.referenceEdges = {};
                    GexfJS.params.dashedEdges = {};
                    GexfJS.params.cnvNodeBadges = {};
                    GexfJS.params.locusSpotlightActive = false;
                    GexfJS.params.locusNodeSpotlight = {};
                    GexfJS.params.locusEdgeSpotlight = {};
                    if (isSummaryView) {
                        GexfJS.params.activePhenomenon = null;
                        GexfJS.params.activeLocusIndex = -1;
                        GexfJS.params.activeSpecialtyLocusIndex = -1;
                        GexfJS.params.focusLocusActive = false;
                        GexfJS.params.specialtyLocusVisitActive = false;
                        GexfJS.params.focusedLocusNodes = {};
                        GexfJS.params.locusContigFilter = {};
                    }
                    this.rebuildPinnedElements();
                }
                if (window.displayPath) window.displayPath(eid, pstr, pattr);
                if (window.GexfJS && GexfJS.oldParams) {
                    delete GexfJS.oldParams.zoomLevel;
                }
                if (isSummaryView && this.itemDetailPanel.customDisplayNode) {
                    this.showDefaultSummary();
                } else {
                    var barEl = document.getElementById('node-active-highlight-bar');
                    if (barEl && window.GexfJS && GexfJS.params && GexfJS.params.path_active) {
                        var edgeCount = GexfJS.params.activeEdges ? Object.keys(GexfJS.params.activeEdges).length : 0;
                        var hlLabel = String(name || pstr || 'Path');
                        barEl.style.display = 'flex';
                        barEl.innerHTML = '<span><i class="fa icon-bullseye" style="color:#d500f9;"></i> <b>Highlighting:</b> ' + hlLabel + ' <span style="color:#666;">(' + edgeCount + ' edges)</span></span>' +
                            '<a href="javascript:void(0)" onclick="window.clearNodePathHighlight(); return false;" style="color:#c62828; font-weight:bold; text-decoration:none; margin-left:8px;" title="Clear path highlight and stay on this view">[Clear]</a>';
                    }
                    this.syncGraphStateToTree();
                }
            });

            window.clearNodePathHighlight = lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params) return;
                this._activeHighlightedPathKey = null;
                var barEl = document.getElementById('node-active-highlight-bar');
                if (barEl) {
                    barEl.style.display = 'none';
                    barEl.innerHTML = '';
                }
                if (GexfJS.params.currentNode === -1 && Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 0) {
                    this.applyMultiNodeSelection();
                    return;
                }
                GexfJS.params.activeEdges = {};
                GexfJS.params.activeEdgeDirs = {};
                GexfJS.params.referenceEdgeDirs = {};
                GexfJS.params.activeNodes = {};
                GexfJS.params.path_active = false;
                GexfJS.params.forceFadeEmptyHighlight = false;
                if (GexfJS.params.currentNode !== -1 && GexfJS.graph && GexfJS.graph.nodeList[GexfJS.params.currentNode]) {
                    var curN = GexfJS.graph.nodeList[GexfJS.params.currentNode];
                    GexfJS.params.currentHighlightName = "Node: " + (curN.label || curN.id);
                }
                if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                this.syncGraphStateToTree();
            });

            startGraphViewer(gexf_dom);
            if (window.updateButtonStates) window.updateButtonStates();
            this._phenomenonDataCache = {};
            this._nodeIdxByIdMap = null;
            this._nodeIdxByIdMapLen = 0;
            this._featureRecordCache = {};
            this._visitSelectionReqSeq = 0;
            this._lastActiveVisitCard = null;
            this.initEdgeFlowDirections();
            this._activeTreeCladeGenomes = null;
            this._activeTreeBranchNodeId = null;
            this._activeTreeBranchNodeIds = [];
            this._activeTreeGroupCount = 0;
            this._treeStatusOverrideHtml = null;
            this.fetchSpecialtyGenes();

            // --- START: AUTO-PIN BLOCKS ---
            if (this.graphSummary && this.graphSummary['block_manifest'] && this.graphSummary['block_manifest'].length > 0) {
                // Determine the correct attribute ID for your blocks
                var blockAttrId = GexfJS._node_attr_value && (GexfJS._node_attr_value['block'] || GexfJS._node_attr_value['block_id'] || GexfJS._node_attr_value['block_name']);
                var edgeBlockAttrId = GexfJS._edge_attr_value && (GexfJS._edge_attr_value['block'] || GexfJS._edge_attr_value['block_id'] || GexfJS._edge_attr_value['block_name']);
                
                if (typeof blockAttrId !== 'undefined' || typeof edgeBlockAttrId !== 'undefined') {
                    // A pleasant, distinct categorical color palette (D3's Category 10)
                    var palette = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
                    var colorIndex = 0;

                    // Identify all Replicon Bridge & Mobile Cassette nodes and their incident attachment edges so every edge
                    // touching a Replicon Bridge or Mobile Cassette node consistently inherits that manifest class color
                    // (with Replicon Bridge taking precedence if an edge bridges both).
                    var rbNodeSet = {};
                    var mcNodeSet = {};
                    var stickyEdgeClass = {};
                    if (typeof blockAttrId !== 'undefined' && GexfJS.graph && GexfJS.graph.nodeList) {
                        GexfJS.graph.nodeList.forEach(function(node) {
                            if (node && node.attributes && node.attributes[blockAttrId]) {
                                var bTokens = String(node.attributes[blockAttrId]).split(',').map(function(s) { return s.trim(); });
                                if (bTokens.indexOf('Replicon Bridge') !== -1) {
                                    rbNodeSet[node.id] = true;
                                }
                                if (bTokens.indexOf('Mobile Cassette') !== -1) {
                                    mcNodeSet[node.id] = true;
                                }
                            }
                        });
                    }
                    if (GexfJS.graph && Array.isArray(GexfJS.graph.edgeList)) {
                        GexfJS.graph.edgeList.forEach(function(eObj) {
                            if (!eObj) return;
                            var sNode = GexfJS.graph.nodeList[eObj.source];
                            var tNode = GexfJS.graph.nodeList[eObj.target];
                            var touchesRb = Boolean((sNode && rbNodeSet[sNode.id]) || (tNode && rbNodeSet[tNode.id]));
                            var touchesMc = Boolean((sNode && mcNodeSet[sNode.id]) || (tNode && mcNodeSet[tNode.id]));
                            if (touchesRb) {
                                stickyEdgeClass[eObj.id] = 'Replicon Bridge';
                                if (eObj.blocks) eObj.blocks['Replicon Bridge'] = true;
                            } else if (touchesMc) {
                                stickyEdgeClass[eObj.id] = 'Mobile Cassette';
                                if (eObj.blocks) eObj.blocks['Mobile Cassette'] = true;
                            }
                        });
                    }

                    this.graphSummary['block_manifest'].forEach(function(blockName) {
                        var elementsToPin = {};
                        var applied = false;

                        // Find all nodes belonging to this block (including multi-block paralog hubs)
                        if (typeof blockAttrId !== 'undefined' && GexfJS.graph && GexfJS.graph.nodeList) {
                            GexfJS.graph.nodeList.forEach(function(node) {
                                if (node.attributes && node.attributes[blockAttrId]) {
                                    var nTokens = String(node.attributes[blockAttrId]).split(',').map(function(s) { return s.trim(); });
                                    if (nTokens.indexOf(blockName) !== -1) {
                                        elementsToPin['n_' + node.id] = true;
                                        applied = true;
                                    }
                                }
                            });
                        }

                        // Include edges belonging to this block; edges touching any Replicon Bridge or Mobile Cassette node
                        // belong strictly to that cross-replicon class so attachment edges share its pinned color.
                        if (typeof edgeBlockAttrId !== 'undefined' && GexfJS.path_highlights && GexfJS.path_highlights[edgeBlockAttrId]) {
                            var matchingEdges = GexfJS.path_highlights[edgeBlockAttrId][blockName];
                            if (matchingEdges) {
                                for (var edgeId in matchingEdges) {
                                    if (stickyEdgeClass[edgeId] && stickyEdgeClass[edgeId] !== blockName) {
                                        continue;
                                    }
                                    elementsToPin['e_' + edgeId] = true;
                                    applied = true;
                                }
                            }
                        }
                        if (blockName === 'Replicon Bridge' || blockName === 'Mobile Cassette') {
                            for (var stEid in stickyEdgeClass) {
                                if (stickyEdgeClass[stEid] === blockName) {
                                    elementsToPin['e_' + stEid] = true;
                                    applied = true;
                                }
                            }
                        }

                        // If we found nodes or edges, pin them with the next color in the palette
                        if (applied) {
                            var color = palette[colorIndex % palette.length];
                            GexfJS.params.userPins["Block: " + blockName] = { color: color, elements: elementsToPin };
                            colorIndex++;
                        }
                    });

                    // Push these newly created pins to the renderer's active list (or stay on Core Conservation if none)
                    if (Object.keys(GexfJS.params.userPins).length > 0) {
                        this.setActiveColorLayer('pins');
                    } else {
                        this.setActiveColorLayer('conservation');
                    }
                }
            }

            window.setInterval = originalSetInterval;

            this.initPhyloTree();
            this.resize();
            this.syncSelectToolbarUI();
            GexfJS.timeRefresh = setInterval(window.traceMap, 60);
            this.showDefaultSummary();

        },

        applyColorToGraph: function(color, customName) {
            if (!window.GexfJS || !GexfJS.params) return;
            if (!GexfJS.params.userPins) GexfJS.params.userPins = {};
            
            var visitInfo = this.getActiveVisitCardInfo ? this.getActiveVisitCardInfo() : null;
            var name = customName || (visitInfo && visitInfo.label) || GexfJS.params.currentHighlightName || "Custom Selection";
            var elementsToPin = {};
            var applied = false;

            if (visitInfo && visitInfo.kind === "specialty_global" && Array.isArray(visitInfo.nodeIds) && visitInfo.nodeIds.length > 0) {
                var specNodeSet = {};
                visitInfo.nodeIds.forEach(function(nid) {
                    specNodeSet[String(nid)] = true;
                    elementsToPin['n_' + nid] = true;
                    applied = true;
                });
                if (GexfJS.graph && Array.isArray(GexfJS.graph.edgeList)) {
                    GexfJS.graph.edgeList.forEach(function(e) {
                        if (!e) return;
                        var sn = GexfJS.graph.nodeList[e.source];
                        var tn = GexfJS.graph.nodeList[e.target];
                        if (sn && tn && specNodeSet[String(sn.id)] && specNodeSet[String(tn.id)]) {
                            elementsToPin['e_' + e.id] = true;
                        }
                    });
                }
            } else {
                // 1. Check for Active Edges (from displayPath links or induced multi-node selection)
                if (GexfJS.params.path_active && GexfJS.params.activeEdges) {
                    Object.keys(GexfJS.params.activeEdges).forEach(function(edgeId) {
                        elementsToPin['e_' + edgeId] = true;
                        applied = true;
                    });
                } 
                // 2. Check for Active Nodes (from Box/Multi-Node Selection or Special Highlights)
                if (GexfJS.params.activeNodes && Object.keys(GexfJS.params.activeNodes).length > 0) {
                    Object.keys(GexfJS.params.activeNodes).forEach(function(nodeId) {
                         elementsToPin['n_' + nodeId] = true;
                         applied = true;
                    });
                }
                if (!applied && GexfJS.params.currentNode !== -1) {
                    var n = GexfJS.graph.nodeList[GexfJS.params.currentNode];
                    if (n) {
                        elementsToPin['n_' + n.id] = true;
                        applied = true;
                    }
                }
            }

            if (applied) {
                // Save to persistent user pins (overwriting if the name already exists) and activate Pinned Manifest color layer
                GexfJS.params.userPins[name] = { color: color, elements: elementsToPin };
                this.setActiveColorLayer('pins');
                
                var isSummaryView = Boolean(
                    GexfJS.params.currentNode === -1 &&
                    (!Array.isArray(this.multiSelectedNodeIndices) || this.multiSelectedNodeIndices.length === 0)
                );
                // Refresh the summary panel if currently on the summary view, or refresh multi-node selection
                if (isSummaryView && this.itemDetailPanel.customDisplayNode) {
                    this.showDefaultSummary();
                } else if (Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 0 && GexfJS.params.currentNode === -1) {
                    this.updateMultiNodeSelection(this.selection, this.multiSelectedNodeIndices, false, false, name, color);
                }
            }
        },

        applyMultiNodeSelection: function() {
            if (!window.GexfJS || !GexfJS.graph) return;
            var indices = Array.isArray(this.multiSelectedNodeIndices) ? this.multiSelectedNodeIndices : [];
            if (indices.length === 0) {
                window.displayNode(-1);
                return;
            }

            // Clear phenomenon states and single-node neighbor lens
            if (!this._applyingTreeAction && this._treeClickMode !== 'filter') {
                this.resetTreeSelectionVisualsOnly();
            }
            GexfJS.params.forceFadeEmptyHighlight = false;
            GexfJS.params.currentNode = -1;
            GexfJS.params.activePhenomenon = null;
            GexfJS.params.focusLocusActive = false;
            GexfJS.params.referenceEdges = {};
            GexfJS.params.locusContigFilter = {};
            GexfJS.params.locusSpotlightContigs = {};
            GexfJS.params.locusSpotlightActive = false;
            GexfJS.params.locusNodeSpotlight = {};
            GexfJS.params.locusEdgeSpotlight = {};
            GexfJS.params.anchorNodes = {};
            GexfJS.params.cnvNodeBadges = {};
            GexfJS.params.dashedEdges = {};

            var activeNodes = {};
            var selectedIdxSet = {};
            var selectedNodes = [];
            indices.forEach(function(idx) {
                var n = GexfJS.graph.nodeList[idx];
                if (n) {
                    activeNodes[n.id] = true;
                    selectedIdxSet[idx] = true;
                    selectedNodes.push({ index: idx, node: n });
                }
            });

            // Highlight induced edges connecting selected nodes
            var _self = this;
            var activeTreeGenSet = null;
            if (Array.isArray(this._activeTreeCladeGenomes) && this._activeTreeCladeGenomes.length > 0) {
                activeTreeGenSet = {};
                this._activeTreeCladeGenomes.forEach(function(gid) { activeTreeGenSet[gid] = true; });
            }
            var activeEdges = {};
            var activeEdgeDirs = {};
            if (GexfJS.graph.edgeList) {
                GexfJS.graph.edgeList.forEach(function(e) {
                    if (e && selectedIdxSet[e.source] && selectedIdxSet[e.target]) {
                        activeEdges[e.id] = true;
                        activeEdgeDirs[e.id] = _self.computeEdgeDirMask(e, null, activeTreeGenSet, null);
                    }
                });
            }

            GexfJS.params.activeNodes = activeNodes;
            GexfJS.params.activeEdges = activeEdges;
            GexfJS.params.activeEdgeDirs = activeEdgeDirs;
            GexfJS.params.referenceEdgeDirs = {};
            GexfJS.params.path_active = Object.keys(activeEdges).length > 0;
            GexfJS.params.currentHighlightName = selectedNodes.length === 1
                ? ("Node: " + (selectedNodes[0].node.label || selectedNodes[0].node.id))
                : ("Selected Nodes (" + selectedNodes.length + ")");
            delete GexfJS.oldParams.zoomLevel;
            this.syncSelectToolbarUI();

            var featureAttrIndex = GexfJS._node_attr_value ? GexfJS._node_attr_value["features"] : null;
            var fallbackRecords = [];
            var seenFeatureIds = {};
            var targetIds = [];
            var pureGenomeIds = [];
            var seenGenomeIds = {};

            selectedNodes.forEach(lang.hitch(this, function(entry) {
                var node = entry.node;
                var hasFeatures = false;
                if (featureAttrIndex !== null && typeof featureAttrIndex !== 'undefined' && node.attributes && node.attributes[featureAttrIndex]) {
                    try {
                        var rawJson = node.attributes[featureAttrIndex].replace(/""/g, '"');
                        var featureMap = JSON.parse(rawJson);
                        Object.keys(featureMap).forEach(lang.hitch(this, function(genomeId) {
                            if (genomeId === "info") return;
                            seenGenomeIds[genomeId] = true;
                            var gName = (this.genomeNameMap && this.genomeNameMap[genomeId]) ? this.genomeNameMap[genomeId] : genomeId;
                            var contigs = featureMap[genomeId] || {};
                            Object.keys(contigs).forEach(function(contigId) {
                                var feats = contigs[contigId] || [];
                                feats.forEach(function(fid) {
                                    var cleanFid = String(fid).replace(/"/g, '');
                                    hasFeatures = true;
                                    if (!seenFeatureIds[cleanFid]) {
                                        seenFeatureIds[cleanFid] = true;
                                        targetIds.push(cleanFid);
                                        fallbackRecords.push({
                                            feature_id: cleanFid,
                                            patric_id: cleanFid,
                                            genome_id: genomeId,
                                            genome_name: gName,
                                            contig_id: contigId,
                                            node_id: node.id,
                                            node_label: node.label || node.id
                                        });
                                    }
                                });
                            });
                        }));
                    } catch (e) {
                        console.error("Error parsing features JSON in multi-node selection:", e);
                    }
                }
                if (!hasFeatures && node.label) {
                    var cleanLbl = String(node.label).replace(/"/g, '');
                    if (!seenGenomeIds[cleanLbl]) {
                        seenGenomeIds[cleanLbl] = true;
                        pureGenomeIds.push(cleanLbl);
                    }
                }
            }));

            var MAX_QUERY_FEATURES = 2500;
            var isTruncated = targetIds.length > MAX_QUERY_FEATURES;
            var queryIds = isTruncated ? targetIds.slice(0, MAX_QUERY_FEATURES) : targetIds;

            if (targetIds.length > 0) {
                this.containerType = "feature_data";
                this.updateMultiNodeSelection(fallbackRecords, indices, true, isTruncated);

                var url = PathJoin(this.getDataAPI(), "genome_feature");
                var queryStr = "in(patric_id,(" + queryIds.map(encodeURIComponent).join(",") + "))&select(feature_id,patric_id,genome_id,genome_name,product,gene,refseq_locus_tag)&limit(25000)";
                xhr.post(url, {
                    headers: {
                        accept: "application/json",
                        "X-Requested-With": null,
                        Authorization: authHeader()
                    },
                    handleAs: "json",
                    data: queryStr
                }).then(lang.hitch(this, function(records) {
                    var byPatricId = {};
                    if (!this._featureRecordCache) this._featureRecordCache = {};
                    (records || []).forEach(lang.hitch(this, function(rec) {
                        if (rec && rec.patric_id) {
                            byPatricId[rec.patric_id] = rec;
                            this._featureRecordCache[String(rec.patric_id).trim()] = rec;
                        }
                    }));
                    var merged = fallbackRecords.map(function(fb) {
                        var apiRec = byPatricId[fb.patric_id];
                        if (apiRec) {
                            return lang.mixin({}, fb, apiRec, {
                                feature_id: apiRec.feature_id || fb.feature_id,
                                patric_id: apiRec.patric_id || fb.patric_id,
                                genome_id: apiRec.genome_id || fb.genome_id,
                                genome_name: apiRec.genome_name || fb.genome_name
                            });
                        }
                        return fb;
                    });
                    this.updateMultiNodeSelection(merged, indices, false, isTruncated);
                }), lang.hitch(this, function() {
                    this.updateMultiNodeSelection(fallbackRecords, indices, false, isTruncated);
                }));
            } else if (pureGenomeIds.length > 0) {
                this.containerType = "genome_data";
                var genomeFallback = pureGenomeIds.map(lang.hitch(this, function(gid) {
                    return {
                        genome_id: gid,
                        genome_name: (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid
                    };
                }));
                this.updateMultiNodeSelection(genomeFallback, indices, false, false);
            } else {
                this.updateMultiNodeSelection([], indices, false, false);
            }
        },

        updateMultiNodeSelection: function(records, nodeIndices, isLoading, isTruncated, pinnedName, pinnedColor) {
            this.selection = records || [];
            this.selectionActionBar.set("currentContainerType", this.containerType);
            this.selectionActionBar.set("selection", this.selection);

            var indices = Array.isArray(nodeIndices) ? nodeIndices : (this.multiSelectedNodeIndices || []);
            var featureAttrIndex = (window.GexfJS && GexfJS._node_attr_value) ? GexfJS._node_attr_value["features"] : null;
            var genomeAttrId = (window.GexfJS && GexfJS._edge_attr_value && GexfJS._edge_attr_value['genomes']) ? GexfJS._edge_attr_value['genomes'] : 'genomes';
            var sequenceAttrId = (window.GexfJS && GexfJS._edge_attr_value && GexfJS._edge_attr_value['sequences']) ? GexfJS._edge_attr_value['sequences'] : 'sequences';

            var recordMap = {};
            this.selection.forEach(function(rec) {
                var key = rec.patric_id || rec.feature_id || rec.genome_id;
                if (key) recordMap[key] = rec;
            });

            var uniqueGenomes = {};
            var uniqueContigs = {};
            var genomeToContigs = {};
            var totalFeatureCount = 0;
            var nodeRowsHtml = '';

            indices.forEach(lang.hitch(this, function(idx) {
                var node = (window.GexfJS && GexfJS.graph && GexfJS.graph.nodeList) ? GexfJS.graph.nodeList[idx] : null;
                if (!node) return;
                var nodeGenomes = {};
                var nodeFeatCount = 0;

                if (featureAttrIndex !== null && typeof featureAttrIndex !== 'undefined' && node.attributes && node.attributes[featureAttrIndex]) {
                    try {
                        var rawJson = node.attributes[featureAttrIndex].replace(/""/g, '"');
                        var fMap = JSON.parse(rawJson);
                        Object.keys(fMap).forEach(function(gid) {
                            if (gid === "info") return;
                            uniqueGenomes[gid] = true;
                            nodeGenomes[gid] = true;
                            if (!genomeToContigs[gid]) genomeToContigs[gid] = {};
                            var contigs = fMap[gid] || {};
                            Object.keys(contigs).forEach(function(cid) {
                                uniqueContigs[cid] = true;
                                if (!genomeToContigs[gid][cid]) genomeToContigs[gid][cid] = [];
                                var feats = contigs[cid] || [];
                                nodeFeatCount += feats.length;
                                totalFeatureCount += feats.length;
                                feats.forEach(function(fid) {
                                    var cleanFid = String(fid).replace(/"/g, '');
                                    if (genomeToContigs[gid][cid].indexOf(cleanFid) === -1) {
                                        genomeToContigs[gid][cid].push(cleanFid);
                                    }
                                });
                            });
                        });
                    } catch (e) {}
                }

                var nodeGCount = Object.keys(nodeGenomes).length;
                nodeRowsHtml += '<div style="display:flex; align-items:center; justify-content:space-between; padding:4px 6px; border-bottom:1px solid #eee; font-size:0.84em; gap:6px;">';
                nodeRowsHtml += '<div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;">';
                nodeRowsHtml += '<a href="javascript:void(0)" onclick="window.inspectNodeFromLocus(' + idx + '); return false;" style="color:#4a148c; font-weight:bold; text-decoration:none;" title="Inspect single node details">' + (node.label || node.id) + '</a>';
                nodeRowsHtml += ' <span style="color:#777; font-size:0.9em;">(' + nodeGCount + ' gen, ' + nodeFeatCount + ' feat)</span>';
                nodeRowsHtml += '</div>';
                nodeRowsHtml += '<a href="javascript:void(0)" onclick="window.removeNodeFromSelection(' + idx + '); return false;" style="color:#c62828; font-weight:bold; text-decoration:none; padding:0 4px;" title="Remove node from selection">&times;</a>';
                nodeRowsHtml += '</div>';
            }));

            var allGenomeIds = Object.keys(uniqueGenomes);
            var allContigIds = Object.keys(uniqueContigs);
            var inducedEdgeCount = (window.GexfJS && GexfJS.params && GexfJS.params.activeEdges) ? Object.keys(GexfJS.params.activeEdges).length : 0;
            var titleSpinner = isLoading ? ' <i class="fa fa-spinner fa-spin" style="font-size:0.75em; color:#8e24aa;" title="Loading feature annotations..."></i>' : '';

            var html = '<div style="padding:10px; font-family:inherit;">';
            html += '<div style="margin-bottom:8px; display:flex; align-items:center; justify-content:space-between;">';
            html += '<a href="javascript:void(0)" onclick="window.displayNode(-1); return false;" style="display:inline-block; padding:2px 8px; background:#eef4f9; border:1px solid #bce8f1; border-radius:4px; color:#31708f; font-weight:bold; font-size:0.82em; text-decoration:none;" title="Clear selection and return to Graph Summary">&#9664; Clear &amp; Back to Summary</a>';
            html += '</div>';

            html += '<div style="background:#f3e5f5; border:1px solid #ce93d8; border-left:4px solid #8e24aa; border-radius:4px; padding:8px 10px; margin-bottom:10px;">';
            html += '<div style="font-weight:bold; color:#4a148c; font-size:1.0em; margin-bottom:4px;">Selected Nodes (' + indices.length + ')' + titleSpinner + '</div>';
            html += '<div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; font-size:0.83em; color:#333; margin-bottom:6px;">';
            html += '<div><b>Nodes:</b> ' + indices.length + (inducedEdgeCount > 0 ? ' <span style="color:#666;">(' + inducedEdgeCount + ' edges)</span>' : '') + '</div>';
            html += '<div><b>Features:</b> ' + totalFeatureCount + '</div>';
            html += '<div><b>Genomes:</b> ' + allGenomeIds.length + '</div>';
            html += '<div><b>Contigs:</b> ' + allContigIds.length + '</div>';
            html += '</div>';
            html += '<div style="font-size:0.78em; color:#555; background:rgba(255,255,255,0.7); padding:5px 7px; border-radius:3px; line-height:1.35;">';
            html += '<div>&bull; <b>Selection Tools (SELECT):</b> Switch between <b>Box</b>, <b>Brush</b> (paint angled/curved strands), and <b>Strand</b> (1-click collinear segment).</div>';
            html += '<div>&bull; <b>Add / Remove Nodes:</b> <code>Shift/Cmd+Click</code> to toggle, <code>Alt+Click/Drag</code> to subtract, or <code>Space+Drag</code> to pan.</div>';
            html += '<div>&bull; <b>View Tables:</b> Click <b>FEATURES</b> (' + totalFeatureCount + ') or <b>GENOMES</b> (' + allGenomeIds.length + ') on the Action Bar.</div>';
            html += '<div>&bull; <b>Create Group / Copy:</b> Click <b>GROUP</b> to save a Feature/Genome Group, or <b>COPY</b> to copy IDs, functions, or a TSV table.</div>';
            html += '<div>&bull; <b>Pin Selection:</b> Click <b>PIN</b> on the Action Bar to color and save this selection.</div>';
            html += '</div>';
            if (pinnedName) {
                html += '<div style="margin-top:6px; padding:4px 7px; background:#e8f5e9; border:1px solid #a5d6a7; border-radius:3px; font-size:0.8em; color:#1b5e20;">';
                html += '<span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:' + (pinnedColor || '#8e24aa') + '; margin-right:5px; vertical-align:middle;"></span>';
                html += 'Pinned as <b>' + pinnedName + '</b>';
                html += '</div>';
            }
            html += '</div>';

            if (isTruncated) {
                html += '<div style="color:#856404; font-size:0.8em; margin-bottom:8px; padding:5px 7px; background:#fff3cd; border:1px solid #ffeeba; border-radius:3px;">';
                html += 'Extended annotations fetched for first 2,500 features; all ' + totalFeatureCount + ' features and ' + allGenomeIds.length + ' genomes are included in group actions.';
                html += '</div>';
            }

            // Collapsible list of Selected Nodes
            html += '<details open style="margin-bottom:10px; border:1px solid #ddd; border-radius:4px; background:#fff;">';
            html += '<summary style="padding:6px 8px; font-weight:bold; font-size:0.88em; cursor:pointer; background:#fafafa; color:#333;">Selected Nodes [' + indices.length + ']</summary>';
            html += '<div style="max-height:180px; overflow-y:auto;">' + nodeRowsHtml + '</div>';
            html += '</details>';

            // Collapsible list of Implicated Genomes & Contigs
            if (allGenomeIds.length > 0) {
                html += '<details open style="margin-bottom:10px; border:1px solid #ddd; border-radius:4px; background:#fff;">';
                html += '<summary style="padding:6px 8px; font-weight:bold; font-size:0.88em; cursor:pointer; background:#fafafa; color:#333;">Implicated Genomes [' + allGenomeIds.length + '] &amp; Contigs [' + allContigIds.length + ']</summary>';
                html += '<div style="padding:6px 8px; max-height:260px; overflow-y:auto; font-size:0.84em;">';
                html += '<div id="node-active-highlight-bar" style="display:none; align-items:center; justify-content:space-between; margin-bottom:6px; padding:4px 7px; background:#fdf2ff; border:1px solid #e1bee7; border-left:3px solid #d500f9; border-radius:4px; font-size:0.92em; color:#4a148c;"></div>';
                html += '<div style="margin-bottom:6px; padding-bottom:4px; border-bottom:1px solid #eee; display:flex; gap:10px;">';
                html += '<a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + allGenomeIds.join(',') + '\', \'' + genomeAttrId + '\', \'Selected Genomes (' + allGenomeIds.length + ')\'); return false;" style="color:#1565c0; font-weight:bold; text-decoration:none;" title="Highlight full paths of all genomes in selection">Highlight All Genomes</a>';
                html += '<a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + allContigIds.join(',') + '\', \'' + sequenceAttrId + '\', \'Selected Contigs (' + allContigIds.length + ')\'); return false;" style="color:#1565c0; font-weight:bold; text-decoration:none;" title="Highlight full paths of all contigs in selection">Highlight All Contigs</a>';
                html += '</div>';

                allGenomeIds.forEach(lang.hitch(this, function(gid) {
                    var gName = (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid;
                    var contigsObj = genomeToContigs[gid] || {};
                    var cIds = Object.keys(contigsObj);
                    html += '<div style="margin-bottom:5px;">';
                    html += '<a href="javascript:void(0)" style="font-weight:bold; color:#222;" onclick="window.doHighlightPath(undefined, \'' + gid + '\', \'' + genomeAttrId + '\', \'Genome: ' + gName.replace(/'/g, "&apos;") + '\'); return false;" title="Highlight Genome Edges">' + gName + '</a>';
                    html += ' <span style="color:#777; font-size:0.9em;">(' + cIds.length + ' contig' + (cIds.length === 1 ? '' : 's') + ')</span>';
                    html += '<div style="padding-left:12px; color:#555;">';
                    cIds.forEach(function(cid) {
                        var feats = contigsObj[cid] || [];
                        html += '<div style="margin-top:2px;">';
                        html += '<a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + cid + '\', \'' + sequenceAttrId + '\', \'Contig: ' + cid.replace(/'/g, "&apos;") + '\'); return false;" title="Highlight Contig Edges">' + cid + '</a>';
                        html += ' <span style="color:#888; font-size:0.88em;">[' + feats.length + ' feat]</span>';
                        html += '</div>';
                    });
                    html += '</div></div>';
                }));
                html += '</div></details>';
            }

            html += '</div>';

            if (this.itemDetailPanel.customDisplayNode) {
                this.itemDetailPanel.set('selection', []);
                this.itemDetailPanel.customDisplayNode.innerHTML = html;
            } else {
                this.itemDetailPanel.set('content', html);
            }
            this.syncGraphStateToTree();
        },

        // --- UPDATED SELECTION LOGIC ---
        onGraphSelection: function(ids, featureMap, node) {
            if (!ids || ids.length === 0) return;
            
            // Ensure inputs are strings and clean them up
            var cleanIds = ids.map(function(id) { return String(id).replace(/"/g, ''); });
            var isFeature = cleanIds[0].match(/^fig\|\d+\.\d+/);
            
            var query = "";
            var url = "";
            var fallbackRecords = [];

            if (isFeature) {
                this.containerType = "feature_data";
                url = PathJoin(this.getDataAPI(), "genome_feature");
                // Include feature_id and genome_id so both Feature Group and Genome Group creation work cleanly
                query = "in(patric_id,(" + cleanIds.map(encodeURIComponent).join(",") + "))&select(feature_id,patric_id,genome_id,genome_name,product,gene,refseq_locus_tag)&limit(25000)";
                if (featureMap) {
                    Object.keys(featureMap).forEach(lang.hitch(this, function(genomeId) {
                        if (genomeId === "info") return;
                        var gName = (this.genomeNameMap && this.genomeNameMap[genomeId]) ? this.genomeNameMap[genomeId] : genomeId;
                        var contigs = featureMap[genomeId] || {};
                        Object.keys(contigs).forEach(function(contigId) {
                            var feats = contigs[contigId] || [];
                            feats.forEach(function(fid) {
                                var cleanFid = String(fid).replace(/"/g, '');
                                fallbackRecords.push({
                                    feature_id: cleanFid,
                                    patric_id: cleanFid,
                                    genome_id: genomeId,
                                    genome_name: gName
                                });
                            });
                        });
                    }));
                } else {
                    fallbackRecords = cleanIds.map(function(fid) {
                        var m = fid.match(/^fig\|(\d+\.\d+)/);
                        return {
                            feature_id: fid,
                            patric_id: fid,
                            genome_id: m ? m[1] : undefined
                        };
                    });
                }
            } else {
                this.containerType = "genome_data";
                url = PathJoin(this.getDataAPI(), "genome");
                query = "in(genome_id,(" + cleanIds.map(encodeURIComponent).join(",") + "))&select(genome_id,genome_name)&limit(25000)";
                fallbackRecords = cleanIds.map(lang.hitch(this, function(gid) {
                    return {
                        genome_id: gid,
                        genome_name: (this.genomeNameMap && this.genomeNameMap[gid]) ? this.genomeNameMap[gid] : gid
                    };
                }));
            }

            if (fallbackRecords.length > 0) {
                this.updateSelection(fallbackRecords, featureMap, node, true, false);
            }

            // Execute the query
            xhr.post(url, {
                headers: {
                    accept: "application/json",
                    "X-Requested-With": null,
                    Authorization: authHeader()
                },
                handleAs: "json",
                data: query
            }).then(lang.hitch(this, function(records) {
                // Guard against overwriting panel if the user navigated away (e.g., clicked a phenomenon pill) while XHR was in flight
                if (!window.GexfJS || !GexfJS.params || GexfJS.params.currentNode === -1 || GexfJS.graph.nodeList[GexfJS.params.currentNode] !== node) {
                    return;
                }
                if (records && records.length > 0) {
                    if (isFeature && fallbackRecords.length > 0) {
                        var byPatric = {};
                        records.forEach(function(r) {
                            if (r && r.patric_id) byPatric[r.patric_id] = r;
                        });
                        var merged = fallbackRecords.map(function(fb) {
                            var apiRec = byPatric[fb.patric_id];
                            return apiRec ? lang.mixin({}, fb, apiRec) : fb;
                        });
                        this.updateSelection(merged, featureMap, node, false, false);
                    } else {
                        this.updateSelection(records, featureMap, node, false, false);
                    }
                } else if (fallbackRecords.length > 0) {
                    this.updateSelection(fallbackRecords, featureMap, node, false, false);
                }
            }), lang.hitch(this, function() {
                if (!window.GexfJS || !GexfJS.params || GexfJS.params.currentNode === -1 || GexfJS.graph.nodeList[GexfJS.params.currentNode] !== node) {
                    return;
                }
                if (fallbackRecords.length > 0) {
                    this.updateSelection(fallbackRecords, featureMap, node, false, false);
                }
            }));
        },

        updateSelection: function(records, featureMap, node, isLoading, isTruncated) {
            this.selection = records || [];
            
            this.selectionActionBar.set("currentContainerType", this.containerType);
            this.selectionActionBar.set("selection", this.selection);

            var nodeAttrIdToName = {};
            if (window.GexfJS && GexfJS._node_attr_value) {
                Object.keys(GexfJS._node_attr_value).forEach(function(name){
                    nodeAttrIdToName[GexfJS._node_attr_value[name]] = name;
                });
            }

            var genomeAttrId = (window.GexfJS && GexfJS._edge_attr_value && GexfJS._edge_attr_value['genomes']) ? GexfJS._edge_attr_value['genomes'] : 'genomes';
            var sequenceAttrId = (window.GexfJS && GexfJS._edge_attr_value && GexfJS._edge_attr_value['sequences']) ? GexfJS._edge_attr_value['sequences'] : 'sequences';

            var namedAttrs = {};
            if (node.attributes) {
                Object.keys(node.attributes).forEach(function(attrId){
                    var name = nodeAttrIdToName[attrId];
                    if (name && name !== 'features') {
                        namedAttrs[name] = node.attributes[attrId];
                    }
                });
            }

            // Build discrete biological phenomenon badges for this locus (including edge-implicated and boundary anchor roles)
            var badges = [];
            var badgeStyle = 'display:inline-block; margin:2px 4px 2px 0; padding:2px 8px; border-radius:10px; font-size:0.8em; font-weight:bold; text-decoration:none; cursor:pointer;';
            var curNodeId = String(node.id);
            var cnvClusterSuffix = (namedAttrs['cnv_cluster_id'] && String(namedAttrs['cnv_cluster_id']) !== '0' && String(namedAttrs['cnv_cluster_id']) !== 'None')
                ? (' (Cluster ' + namedAttrs['cnv_cluster_id'] + ')')
                : '';
            var isAltPathNode = String(namedAttrs['alternative_path']).toLowerCase() === 'true' || String(namedAttrs['conflict']) === '4';
            var sbIdSuffix = (namedAttrs['superbubble_id'] && String(namedAttrs['superbubble_id']) !== '0' && String(namedAttrs['superbubble_id']) !== 'None')
                ? (' (' + namedAttrs['superbubble_id'] + ')')
                : (isAltPathNode ? ' (Accessory Island / Indel)' : '');

            var phenomConfigs = [
                {
                    type: 'superbubbles',
                    focalLabel: 'Bounded Variable Locus' + sbIdSuffix,
                    anchorLabel: 'Bounded Variable Locus Anchor',
                    bg: '#e3f2fd', fg: '#1565c0', border: '#64b5f6',
                    desc: 'Bounded allelic variation, cassette, or local accessory island/indel flanked by collinear conserved anchors'
                },
                {
                    type: 'tandem_repeats',
                    focalLabel: 'Local / Tandem CNV' + cnvClusterSuffix,
                    anchorLabel: 'Local CNV Anchor',
                    bg: '#fff3e0', fg: '#e65100', border: '#ffb74d',
                    desc: 'Multi-copy gene family participating in a local tandem repeat or copy number variant'
                },
                {
                    type: 'fragmented_paralogs',
                    focalLabel: 'Fragmented CNV' + cnvClusterSuffix,
                    anchorLabel: 'Fragmented CNV Anchor',
                    bg: '#fce4ec', fg: '#ad1457', border: '#f06292',
                    desc: 'Localized repeat contiguous in reference contigs but split across contigs in fragmented assemblies'
                },
                {
                    type: 'remote_cnv',
                    focalLabel: 'Remote CNV Cluster' + cnvClusterSuffix,
                    anchorLabel: 'Remote CNV Anchor',
                    bg: '#e1f5fe', fg: '#01579b', border: '#4fc3f7',
                    desc: 'Multi-gene paralogous operon, segmental duplication, or dispersed repeat cassette present at distant chromosomal loci'
                },
                {
                    type: 'rearrangements',
                    focalLabel: 'Synteny Breakpoint',
                    anchorLabel: 'Synteny Breakpoint Anchor',
                    bg: '#ffebee', fg: '#c62828', border: '#e57373',
                    desc: 'Conserved multi-gene anchor node where TFS homology signals from different contigs collide'
                },
                {
                    type: 'rearrangement_junctions',
                    focalLabel: 'Rearrangement Junction',
                    anchorLabel: 'Rearrangement Junction Flank',
                    bg: '#fbe9e7', fg: '#bf360c', border: '#ff8a65',
                    desc: 'Boundary gene connected across a direct intra-contig or inter-contig rearrangement jump edge'
                },
                {
                    type: 'translocation_bridges',
                    focalLabel: 'Translocation / Replicon Bridge',
                    anchorLabel: 'Bridge Flanking Anchor',
                    bg: '#e0f2f1', fg: '#00695c', border: '#4db6ac',
                    desc: 'Multi-gene bridge path connecting separate replicons or distant chromosomal loci'
                },
                {
                    type: 'inversions',
                    focalLabel: 'Inverted Block',
                    anchorLabel: 'Inverted Block Anchor',
                    bg: '#ede7f6', fg: '#4527a0', border: '#9575cd',
                    desc: 'Locus participating in a chromosomal inversion relative to the consensus coordinate frame'
                },
                {
                    type: 'breaks',
                    focalLabel: 'Scaffold Bridge',
                    anchorLabel: 'Scaffold / Break Anchor',
                    bg: '#e8f5e9', fg: '#2e7d32', border: '#81c784',
                    desc: 'Candidate syntenic scaffold bridge or contig terminus inside a repetitive gene family'
                }
            ];

            var matchedTranslocationBridgeLocus = false;
            phenomConfigs.forEach(lang.hitch(this, function(cfg) {
                var pData = this.getPhenomenonData(cfg.type);
                var loci = (pData && pData.loci) ? pData.loci : [];
                var matchedAnyLocus = false;

                loci.forEach(function(loc) {
                    var isFocal = loc.focalNodeIds && loc.focalNodeIds.indexOf(curNodeId) !== -1;
                    var isAnchor = !isFocal && loc.anchorNodeIds && loc.anchorNodeIds.indexOf(curNodeId) !== -1;
                    if (!isFocal && !isAnchor) return;
                    matchedAnyLocus = true;
                    if (cfg.type === 'translocation_bridges') {
                        matchedTranslocationBridgeLocus = true;
                    }
                    var locNum = loc.index + 1;

                    if (cfg.type === 'breaks' && isFocal) {
                        var isRepeatBreak = String(namedAttrs['assembly_repeat_break']).toLowerCase() === 'true';
                        var isScaffoldPath = String(namedAttrs['is_scaffold_path']).toLowerCase() === 'true' || !isRepeatBreak;
                        if (isRepeatBreak) {
                            badges.push(
                                '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'breaks\', ' + loc.index + '); return false;" ' +
                                'style="' + badgeStyle + ' background:#fff8e1; color:#f57f17; border:1px solid #ffd54f;" ' +
                                'title="Contig terminus inside a repetitive gene family — click to open Locus #' + locNum + ' in Dynamic Visit View">' +
                                'Assembly Repeat Break &middot; Locus #' + locNum + ' &#8599;</a>'
                            );
                        }
                        if (isScaffoldPath) {
                            badges.push(
                                '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'breaks\', ' + loc.index + '); return false;" ' +
                                'style="' + badgeStyle + ' background:#e8f5e9; color:#2e7d32; border:1px solid #81c784;" ' +
                                'title="Candidate syntenic scaffold bridge connecting fragmented contigs — click to open Locus #' + locNum + ' in Dynamic Visit View">' +
                                'Scaffold Bridge &middot; Locus #' + locNum + ' &#8599;</a>'
                            );
                        }
                        return;
                    }

                    var copyTag = (isFocal && loc.nodeBadges && loc.nodeBadges[curNodeId]) ? (' [Copy ' + loc.nodeBadges[curNodeId] + ']') : '';
                    var backTag = loc.backendIdBadge ? (' &middot; ' + loc.backendIdBadge) : '';
                    var lbl = (isFocal ? cfg.focalLabel : cfg.anchorLabel) + copyTag + ' &middot; Locus #' + locNum + backTag;
                    var bdrStyle = isAnchor ? '1px dashed ' + cfg.border : '1px solid ' + cfg.border;
                    var roleNote = isAnchor ? ' (Flanking / Boundary Anchor)' : '';
                    badges.push(
                        '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'' + cfg.type + '\', ' + loc.index + '); return false;" ' +
                        'style="' + badgeStyle + ' background:' + cfg.bg + '; color:' + cfg.fg + '; border:' + bdrStyle + ';" ' +
                        'title="' + cfg.desc + roleNote + ' — click to open Locus #' + locNum + ' in Dynamic Visit View">' +
                        lbl + ' &#8599;</a>'
                    );
                });

                // Fallback if node has explicit attribute flag even without a multi-element locus
                if (!matchedAnyLocus && pData && pData.explicitNodes && pData.explicitNodes[curNodeId]) {
                    badges.push(
                        '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'' + cfg.type + '\', 0); return false;" ' +
                        'style="' + badgeStyle + ' background:' + cfg.bg + '; color:' + cfg.fg + '; border:1px solid ' + cfg.border + ';" ' +
                        'title="' + cfg.desc + ' — click to open in Dynamic Visit View">' +
                        cfg.focalLabel + ' &#8599;</a>'
                    );
                }
            }));

            // Check if node or any incident edge is classified as a cross-block Replicon Bridge
            var isRepliconBridgeNode = String(namedAttrs['block'] || '').split(',').map(function(s) { return s.trim(); }).indexOf('Replicon Bridge') !== -1;
            if (!isRepliconBridgeNode && window.GexfJS && GexfJS.graph && GexfJS._edge_attr_value) {
                var eBlockAttrId = GexfJS._edge_attr_value['block_name'] || GexfJS._edge_attr_value['block_id'] || GexfJS._edge_attr_value['block'];
                var rbEdges = (typeof eBlockAttrId !== 'undefined' && GexfJS.path_highlights && GexfJS.path_highlights[eBlockAttrId])
                    ? GexfJS.path_highlights[eBlockAttrId]['Replicon Bridge']
                    : null;
                if (rbEdges) {
                    for (var rbEid in rbEdges) {
                        var rbE = GexfJS.graph.edgeLookup && GexfJS.graph.edgeLookup[rbEid];
                        if (rbE) {
                            var sN = GexfJS.graph.nodeList[rbE.source];
                            var tN = GexfJS.graph.nodeList[rbE.target];
                            if ((sN && String(sN.id) === curNodeId) || (tN && String(tN.id) === curNodeId)) {
                                isRepliconBridgeNode = true;
                                break;
                            }
                        }
                    }
                }
            }
            if (isRepliconBridgeNode && !matchedTranslocationBridgeLocus) {
                badges.push(
                    '<a href="javascript:void(0)" onclick="window.openPhenomenonLocusFromNode(\'translocation_bridges\', 0); return false;" ' +
                    'style="' + badgeStyle + ' background:#e0f2f1; color:#00695c; border:1px solid #4db6ac;" ' +
                    'title="Cross-replicon bridge or mobile hub connecting distinct Major Blocks — click to open in Translocation &amp; Replicon Bridges">' +
                    'Replicon Bridge &#8599;</a>'
                );
            }

            // Detect paralogous loci sharing the same protein family across the graph
            var curFamily = namedAttrs['family'] || node.label;
            var famEsc = curFamily ? String(curFamily).replace(/\\/g, '\\\\').replace(/'/g, "\\'") : '';
            var paralogNodes = [];
            if (curFamily && window.GexfJS && GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) {
                var famAttrId = (GexfJS._node_attr_value && GexfJS._node_attr_value['family']) ? GexfJS._node_attr_value['family'] : 'family';
                GexfJS.graph.nodeList.forEach(function(n, idx) {
                    if (String(n.id) === String(node.id)) return;
                    var nFam = (n.attributes && n.attributes[famAttrId]) ? n.attributes[famAttrId] : n.label;
                    if (String(nFam) === String(curFamily)) {
                        paralogNodes.push({ idx: idx, id: n.id, label: n.label || n.id });
                    }
                });
            }
            if (paralogNodes.length > 0) {
                badges.push(
                    '<a href="javascript:void(0)" onclick="window.selectFamilyNodes(\'' + famEsc + '\'); return false;" ' +
                    'style="' + badgeStyle + ' background:#e0f7fa; color:#006064; border:1px solid #80deea;" ' +
                    'title="Gene family appears at multiple distinct syntenic loci across the graph — click to select all ' + (paralogNodes.length + 1) + ' paralogous nodes">' +
                    'Paralogous Loci (' + (paralogNodes.length + 1) + ') &#8599;</a>'
                );
            }

            // Add Specialty Gene badges if this node has sp_gene hits
            var nodeSpecEntry = (this.specialtyGeneData && this.specialtyGeneData.byNodeId) ? this.specialtyGeneData.byNodeId[curNodeId] : null;
            if (nodeSpecEntry && nodeSpecEntry.categories) {
                var specCatsMeta = this.getSpecialtyCategoryMeta();
                var activeSpecMap = (window.GexfJS && GexfJS.params && GexfJS.params.activeSpecialtyCategories) ? GexfJS.params.activeSpecialtyCategories : {};
                specCatsMeta.forEach(function(sm) {
                    var recs = nodeSpecEntry.categories[sm.property];
                    if (!recs || recs.length === 0) return;
                    var isMarked = Boolean(activeSpecMap[sm.property]);
                    var srcs = {};
                    var uniqFeats = {};
                    recs.forEach(function(r) {
                        if (r.source) srcs[r.source] = true;
                        if (r.patric_id) uniqFeats[r.patric_id] = true;
                    });
                    var featTotal = Object.keys(uniqFeats).length || recs.length;
                    var srcList = Object.keys(srcs).join(', ');
                    var safePropJs = sm.property.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                    var bStyle = isMarked
                        ? (badgeStyle + ' background:' + sm.color + '; color:#fff; border:1px solid ' + sm.color + ';')
                        : (badgeStyle + ' background:' + sm.bg + '; color:' + sm.color + '; border:1px dashed ' + sm.color + ';');
                    var bTitle = ('Specialty Gene: ' + sm.label + ' [' + sm.tag + '] (' + featTotal + ' feature' + (featTotal === 1 ? '' : 's') + (srcList ? ' from ' + srcList : '') + ') — Click to toggle ' + sm.label + ' markers on graph').replace(/"/g, '&quot;');
                    badges.push(
                        '<a href="javascript:void(0)" onclick="window.toggleSpecialtyCategory(\'' + safePropJs + '\', event); return false;" style="' + bStyle + '" title="' + bTitle + '">&#9670; ' + sm.label + ' [' + sm.tag + ']' + (isMarked ? ' &#10003;' : '') + '</a>'
                    );
                });
            }

            var attrHtml = '<div style="margin-bottom:10px; font-size:0.9em; color:#555;">';
            if (badges.length > 0) {
                attrHtml += '<div style="margin-bottom:6px;">' + badges.join('') + '</div>';
            }
            if (paralogNodes.length > 0) {
                var maxParalogs = 10;
                var renderParalogLink = function(p) {
                    return '<a href="#" onclick="window.inspectNodeFromLocus(' + p.idx + '); return false;" style="color:#006064; text-decoration:underline; margin-right:6px;" title="Center and inspect node ' + p.id + '">Node ' + p.id + '</a>';
                };
                var paralogLinks = paralogNodes.slice(0, maxParalogs).map(renderParalogLink).join('');
                if (paralogNodes.length > maxParalogs) {
                    var extraCount = paralogNodes.length - maxParalogs;
                    var extraLinks = paralogNodes.slice(maxParalogs).map(renderParalogLink).join('');
                    paralogLinks += '<a href="#" onclick="this.style.display=\'none\'; this.nextElementSibling.style.display=\'inline\'; return false;" style="color:#666; font-size:0.9em; text-decoration:none; margin-right:6px;" title="Click to show remaining ' + extraCount + ' paralogous loci">... +' + extraCount + ' more</a>' +
                        '<span style="display:none;">' + extraLinks + '</span>';
                }
                attrHtml += '<div style="margin-bottom:6px; padding:4px 6px; background:#f0fbfc; border:1px solid #b2ebf2; border-radius:4px;">' +
                    '<b>Other Paralogous Loci (' + paralogNodes.length + '):</b> ' + paralogLinks +
                    '<a href="#" onclick="window.selectFamilyNodes(\'' + famEsc + '\'); return false;" style="color:#0277bd; font-weight:bold; text-decoration:underline; margin-left:4px;" title="Select all ' + (paralogNodes.length + 1) + ' nodes of this family for comparative analysis">[Select all ' + (paralogNodes.length + 1) + ']</a>' +
                    '</div>';
            }
            attrHtml += '<div><b>Node ID:</b> ' + node.id + '</div>';
            Object.keys(namedAttrs).forEach(function(name){
                attrHtml += '<div><b>' + name + ':</b> ' + namedAttrs[name] + '</div>';
            });
            attrHtml += '</div>';

            var linksHtml = '';
            var recordMap = {};
            this.selection.forEach(function(rec) { 
                var key = rec.patric_id || rec.genome_id;
                recordMap[key] = rec; 
            });

            if (featureMap) {
                var allGenomes = Object.keys(featureMap).filter(function(k) {
                    return k !== "info" && k !== "md5" && k !== "start" && k !== "end";
                });
                var allSequences = [];
                var hierarchyHtml = '<div class="graph-links" style="font-size:0.9em;">';
                var byPatricSpec = (this.specialtyGeneData && this.specialtyGeneData.byPatricId) ? this.specialtyGeneData.byPatricId : {};
                var catByPropSpec = (this.specialtyGeneData && this.specialtyGeneData.catByProp) ? this.specialtyGeneData.catByProp : {};
                
                allGenomes.forEach(lang.hitch(this, function(genomeId) {
                    var contigs = featureMap[genomeId];
                    if (!contigs || typeof contigs !== 'object') return;
                    var genomeSequences = Object.keys(contigs);
                    allSequences = allSequences.concat(genomeSequences);
                    
                    var genomeName = genomeId;
                    if (this.genomeNameMap && this.genomeNameMap[genomeId]) {
                        genomeName = this.genomeNameMap[genomeId];
                    } else {
                        var firstSeq = genomeSequences[0];
                        if(firstSeq && contigs[firstSeq][0] && recordMap[contigs[firstSeq][0]] && recordMap[contigs[firstSeq][0]].genome_name){
                            genomeName = recordMap[contigs[firstSeq][0]].genome_name;
                        }
                    }

                    hierarchyHtml += '<div style="margin-top:5px;">';
                    // Inline color boxes removed
                    hierarchyHtml += '<a href="javascript:void(0)" style="font-weight:bold;" onclick="window.doHighlightPath(undefined, \'' + genomeId + '\', \'' + genomeAttrId + '\', \'Genome: ' + genomeName.replace(/'/g, "&apos;") + '\'); return false;" title="Highlight Genome Edges">' + genomeName + '</a>:';
                    hierarchyHtml += '<div style="padding-left:20px;">';

                    Object.keys(contigs).forEach(function(contigId) {
                        hierarchyHtml += '<div>';
                        // Inline color boxes removed
                        hierarchyHtml += '<a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + contigId + '\', \'' + sequenceAttrId + '\', \'Contig: ' + contigId.replace(/'/g, "&apos;") + '\'); return false;" title="Highlight Contig Edges">' + contigId + '</a>:';
                        hierarchyHtml += '</div>';
                        
                        var feats = contigs[contigId];
                        
                        feats.forEach(function(fid) {
                            var cleanFid = String(fid).replace(/"/g, '').trim();
                            var displayLabel = "[" + cleanFid + "]";
                            
                            if(recordMap[cleanFid]) {
                                var extras = [];
                                if (recordMap[cleanFid].gene) extras.push(recordMap[cleanFid].gene);
                                if (recordMap[cleanFid].refseq_locus_tag) extras.push(recordMap[cleanFid].refseq_locus_tag);
                                if (recordMap[cleanFid].product) extras.push(recordMap[cleanFid].product);
                                
                                if (extras.length > 0) {
                                    displayLabel += " <span style='color:#666;'>(" + extras.join(" | ") + ")</span>";
                                }
                            }

                            var fidSpecs = byPatricSpec[cleanFid];
                            var fidSpecPills = '';
                            if (fidSpecs && fidSpecs.length > 0) {
                                var seenFidProps = {};
                                fidSpecs.forEach(function(sr) {
                                    var pKey = sr.property;
                                    var dKey = pKey + ':' + (sr.source || '');
                                    if (seenFidProps[dKey]) return;
                                    seenFidProps[dKey] = true;
                                    var cm = catByPropSpec[pKey] || { tag: pKey, color: '#d32f2f', bg: '#ffebee', border: '#ef9a9a' };
                                    var pillText = cm.tag + (sr.source ? ':' + sr.source : '') + (sr.gene ? ' ' + sr.gene : '');
                                    fidSpecPills += ' <span style="display:inline-block; padding:0px 4px; font-size:0.8em; font-weight:bold; border-radius:3px; background:' + cm.bg + '; color:' + cm.color + '; border:1px solid ' + cm.border + ';" title="' + (pKey + (sr.product ? ' — ' + sr.product : '')).replace(/"/g, '&quot;') + '">&#9670; ' + pillText + '</span>';
                                });
                            }

                            hierarchyHtml += '<div style="padding-left:10px; margin-bottom: 2px;">';
                            // --- CHANGED: Standard hyperlink opening in a new tab to the Feature page ---
                            hierarchyHtml += '<a href="/view/Feature/' + encodeURIComponent(cleanFid) + '" target="_blank" title="Open Feature Page in New Tab">' + displayLabel + '</a>' + fidSpecPills;
                            hierarchyHtml += '</div>';
                        });
                    });
                    hierarchyHtml += '</div></div>';
                }));
                hierarchyHtml += '</div>';

                var isPathActiveNow = Boolean(window.GexfJS && GexfJS.params && GexfJS.params.path_active);
                var activeEdgeCountNow = (isPathActiveNow && GexfJS.params.activeEdges) ? Object.keys(GexfJS.params.activeEdges).length : 0;
                var activeHlNameNow = (isPathActiveNow && GexfJS.params.currentHighlightName) ? String(GexfJS.params.currentHighlightName) : '';
                var barDisplay = isPathActiveNow ? 'flex' : 'none';
                var barInner = isPathActiveNow
                    ? ('<span><i class="fa icon-bullseye" style="color:#d500f9;"></i> <b>Highlighting:</b> ' + activeHlNameNow + ' <span style="color:#666;">(' + activeEdgeCountNow + ' edges)</span></span>' +
                       '<a href="javascript:void(0)" onclick="window.clearNodePathHighlight(); return false;" style="color:#c62828; font-weight:bold; text-decoration:none; margin-left:8px;" title="Clear path highlight and stay on this view">[Clear]</a>')
                    : '';

                var summaryHtml = '<div style="margin-bottom:10px; padding-bottom:5px; border-bottom:1px solid #ccc;">';
                summaryHtml += '<div id="node-active-highlight-bar" style="display:' + barDisplay + '; align-items:center; justify-content:space-between; margin-bottom:6px; padding:4px 7px; background:#fdf2ff; border:1px solid #e1bee7; border-left:3px solid #d500f9; border-radius:4px; font-size:0.84em; color:#4a148c;">' + barInner + '</div>';
                summaryHtml += '<div style="margin-bottom:4px;"><b><a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + allGenomes.join(',') + '\', \'' + genomeAttrId + '\', \'Genomes: ' + allGenomes.length + '\'); return false;">Genomes[' + allGenomes.length + ']</a></b></div>';
                summaryHtml += '<div><b><a href="javascript:void(0)" onclick="window.doHighlightPath(undefined, \'' + allSequences.join(',') + '\', \'' + sequenceAttrId + '\', \'Sequences: ' + allSequences.length + '\'); return false;">Sequences[' + allSequences.length + ']</a></b></div>';
                
                if (isTruncated) {
                    summaryHtml += '<div style="color:#d9534f; font-size:0.85em; margin-top:5px; padding:3px; background:#fdf0f0; border:1px solid #ebccd1; border-radius:3px;">';
                    summaryHtml += '<i class="fa fa-exclamation-triangle"></i> Node contains too many features. Display truncated to first 500 to maintain performance.';
                    summaryHtml += '</div>';
                }
                
                summaryHtml += '</div>';
                linksHtml = summaryHtml + hierarchyHtml;
            } else {
                linksHtml += '<ul style="margin-top:10px; padding-left:20px; list-style-type: square;">';
                (records || []).forEach(function(rec) {
                    var id = rec.genome_id || rec.patric_id;
                    var name = rec.genome_name || id;
                    // For pure genome nodes, pointing to the genome page
                    linksHtml += '<li><a href="/view/Genome/' + encodeURIComponent(id) + '" target="_blank" title="Open Genome Page in New Tab">' + name + '</a></li>';
                });
                linksHtml += '</ul>';
            }

            var titleSpinner = isLoading ? ' <i class="fa fa-spinner fa-spin" style="font-size:0.6em; color:#999;" title="Fetching extended annotations..."></i>' : '';

            var content = '<div style="padding:10px;">';
            if (this.savedPhenomenonContext && (this.savedPhenomenonContext.type || this.savedPhenomenonContext.isSpecialtyFocus)) {
                var backLabel = this.savedPhenomenonContext.highlightName || 'Locus';
                var isSpecBack = Boolean(this.savedPhenomenonContext.isSpecialtyFocus);
                var backStyle = isSpecBack
                    ? 'display:inline-block; padding:3px 8px; background:#fdecee; border:1px solid #e5989b; border-radius:4px; color:#8e1d24; font-weight:bold; font-size:0.82em; text-decoration:none;'
                    : 'display:inline-block; padding:3px 8px; background:#f3e5f5; border:1px solid #ce93d8; border-radius:4px; color:#4a148c; font-weight:bold; font-size:0.82em; text-decoration:none;';
                content += '<div style="margin-bottom:8px; display:flex; align-items:center; justify-content:space-between; gap:4px;">';
                content += '<a href="javascript:void(0)" onclick="window.restorePhenomenonContext(); return false;" style="' + backStyle + '" title="Return to the active locus stepper">&#9664; Back to ' + backLabel + '</a>';
                content += '<a href="javascript:void(0)" onclick="window.displayNode(-1); return false;" style="font-size:0.8em; color:#666; text-decoration:none;" title="Return to full Graph Summary">Summary</a>';
                content += '</div>';
            } else {
                content += '<div style="margin-bottom:8px;">';
                content += '<a href="javascript:void(0)" onclick="window.displayNode(-1); return false;" style="display:inline-block; padding:2px 8px; background:#eef4f9; border:1px solid #bce8f1; border-radius:4px; color:#31708f; font-weight:bold; font-size:0.82em; text-decoration:none;" title="Clear selection and return to Graph Summary">&#9664; Back to Summary</a>';
                content += '</div>';
            }
            content += '<div style="margin-bottom:5px;"><h3 style="margin:0; display:inline; word-wrap:break-word;">' + node.label + titleSpinner + '</h3></div>';
            content += attrHtml;
            content += linksHtml;
            content += '</div>';

            if (this.itemDetailPanel.customDisplayNode) {
                this.itemDetailPanel.set('selection', []); 
                this.itemDetailPanel.customDisplayNode.innerHTML = content;
            } else {
                this.itemDetailPanel.set('content', content);
            }
            this.syncGraphStateToTree();
        },

        // =========================================================================
        // COORDINATED PHYLOGENETIC TREE (PhyloTreeSvg) METHODS
        // =========================================================================
        getAllGraphGenomes: function() {
            var gMap = {};
            if (this.graphSummary && this.graphSummary.contig_map) {
                Object.keys(this.graphSummary.contig_map).forEach(function(g) { gMap[g] = true; });
            }
            if (window.GexfJS && GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) {
                GexfJS.graph.nodeList.forEach(function(n) {
                    if (n && n.genomes) {
                        Object.keys(n.genomes).forEach(function(g) { gMap[g] = true; });
                    }
                    if (n && n.featureMap) {
                        Object.keys(n.featureMap).forEach(function(g) {
                            if (g !== 'info' && g !== 'md5' && g !== 'start' && g !== 'end') {
                                gMap[g] = true;
                            }
                        });
                    }
                });
            }
            return Object.keys(gMap).sort();
        },

        computeFallbackSyntenyNewick: function() {
            var genomes = this.getAllGraphGenomes();
            var nGen = genomes.length;
            if (nGen === 0) return ";";
            if (nGen === 1) return "(" + genomes[0] + ":0.01);";
            if (nGen === 2) return "(" + genomes[0] + ":0.01," + genomes[1] + ":0.01);";

            var genomeNodes = {};
            var genomeEdges = {};
            genomes.forEach(function(g) {
                genomeNodes[g] = {};
                genomeEdges[g] = {};
            });

            if (window.GexfJS && GexfJS.graph) {
                (GexfJS.graph.nodeList || []).forEach(function(n) {
                    if (!n) return;
                    var nid = String(n.id);
                    if (n.genomes) {
                        Object.keys(n.genomes).forEach(function(g) {
                            if (genomeNodes[g]) genomeNodes[g][nid] = true;
                        });
                    } else if (n.featureMap) {
                        Object.keys(n.featureMap).forEach(function(g) {
                            if (genomeNodes[g]) genomeNodes[g][nid] = true;
                        });
                    }
                });
                (GexfJS.graph.edgeList || []).forEach(function(e) {
                    if (!e || !e.genomes) return;
                    var eid = String(e.id);
                    Object.keys(e.genomes).forEach(function(g) {
                        if (genomeEdges[g]) genomeEdges[g][eid] = true;
                    });
                });
            }

            var edgeLists = {};
            var nodeLists = {};
            genomes.forEach(function(g) {
                edgeLists[g] = Object.keys(genomeEdges[g]);
                nodeLists[g] = Object.keys(genomeNodes[g]);
            });

            var dist = {};
            for (var i = 0; i < nGen; i++) {
                dist[i] = {};
                dist[i][i] = 0.0;
            }
            for (var i2 = 0; i2 < nGen; i2++) {
                var gi = genomes[i2];
                var eiList = edgeLists[gi];
                var niList = nodeLists[gi];
                for (var j2 = i2 + 1; j2 < nGen; j2++) {
                    var gj = genomes[j2];
                    var ejMap = genomeEdges[gj];
                    var njMap = genomeNodes[gj];
                    var sharedE = 0;
                    for (var k = 0; k < eiList.length; k++) {
                        if (ejMap[eiList[k]]) sharedE++;
                    }
                    var denomE = eiList.length + edgeLists[gj].length;
                    var dEdge = denomE > 0 ? (1.0 - (2.0 * sharedE) / denomE) : 1.0;

                    var sharedN = 0;
                    for (var k2 = 0; k2 < niList.length; k2++) {
                        if (njMap[niList[k2]]) sharedN++;
                    }
                    var denomN = niList.length + nodeLists[gj].length;
                    var dNode = denomN > 0 ? (1.0 - (2.0 * sharedN) / denomN) : 1.0;

                    var dij = Math.max(1e-5, 0.7 * dEdge + 0.3 * dNode);
                    dist[i2][j2] = dij;
                    dist[j2][i2] = dij;
                }
            }

            // Neighbor-Joining (Saitou & Nei 1987)
            var adj = {};
            var tipLabels = {};
            var active = [];
            for (var idx = 0; idx < nGen; idx++) {
                adj[idx] = {};
                tipLabels[idx] = genomes[idx];
                active.push(idx);
            }
            var nextNode = nGen;

            while (active.length > 2) {
                var m = active.length;
                var rSum = {};
                for (var a = 0; a < m; a++) {
                    var u0 = active[a];
                    var s = 0;
                    for (var b = 0; b < m; b++) {
                        if (a !== b) s += dist[u0][active[b]];
                    }
                    rSum[u0] = s;
                }
                var bestU = active[0], bestV = active[1], bestQ = Infinity;
                for (var a2 = 0; a2 < m; a2++) {
                    var u1 = active[a2];
                    for (var b2 = a2 + 1; b2 < m; b2++) {
                        var v1 = active[b2];
                        var q = (m - 2) * dist[u1][v1] - rSum[u1] - rSum[v1];
                        if (q < bestQ) {
                            bestQ = q;
                            bestU = u1;
                            bestV = v1;
                        }
                    }
                }
                var dUV = dist[bestU][bestV];
                var delta = (rSum[bestU] - rSum[bestV]) / (m - 2);
                var limU = Math.max(1e-5, 0.5 * (dUV + delta));
                var limV = Math.max(1e-5, 0.5 * (dUV - delta));

                var w = nextNode++;
                adj[w] = {};
                adj[w][bestU] = limU;
                adj[w][bestV] = limV;
                adj[bestU][w] = limU;
                adj[bestV][w] = limV;

                dist[w] = {};
                dist[w][w] = 0.0;
                var nextActive = [];
                for (var c = 0; c < m; c++) {
                    var kc = active[c];
                    if (kc === bestU || kc === bestV) continue;
                    var dwk = Math.max(1e-5, 0.5 * (dist[bestU][kc] + dist[bestV][kc] - dUV));
                    dist[w][kc] = dwk;
                    dist[kc][w] = dwk;
                    nextActive.push(kc);
                }
                nextActive.push(w);
                active = nextActive;
            }

            var finalU = active[0], finalV = active[1];
            var finalD = Math.max(1e-5, dist[finalU][finalV]);
            adj[finalU][finalV] = finalD;
            adj[finalV][finalU] = finalD;

            // Midpoint rooting
            var bfsPatristic = function(startNode) {
                var visited = {};
                visited[startNode] = { dist: 0.0, parent: null };
                var stack = [startNode];
                while (stack.length > 0) {
                    var curr = stack.pop();
                    var curD = visited[curr].dist;
                    var nbs = Object.keys(adj[curr]);
                    for (var ni = 0; ni < nbs.length; ni++) {
                        var nb = parseInt(nbs[ni], 10);
                        if (!visited[nb]) {
                            visited[nb] = { dist: curD + adj[curr][nb], parent: curr };
                            stack.push(nb);
                        }
                    }
                }
                return visited;
            };

            var maxSpan = -1.0;
            var farA = 0, farB = 1, farVis = null;
            for (var t1 = 0; t1 < nGen; t1++) {
                var vis = bfsPatristic(t1);
                for (var t2 = t1 + 1; t2 < nGen; t2++) {
                    if (vis[t2] && vis[t2].dist > maxSpan) {
                        maxSpan = vis[t2].dist;
                        farA = t1;
                        farB = t2;
                        farVis = vis;
                    }
                }
            }

            var path = [];
            var curP = farB;
            while (curP !== null && typeof curP !== 'undefined') {
                path.push(curP);
                curP = farVis && farVis[curP] ? farVis[curP].parent : null;
            }
            path.reverse();

            var halfSpan = maxSpan / 2.0;
            var accum = 0.0;
            var rootA = path[0], rootB = path[1];
            var distFromA = adj[rootA][rootB] / 2.0;
            for (var pi = 0; pi < path.length - 1; pi++) {
                var pA = path[pi], pB = path[pi + 1];
                var eLen = adj[pA][pB];
                if (accum + eLen >= halfSpan) {
                    rootA = pA;
                    rootB = pB;
                    distFromA = halfSpan - accum;
                    break;
                }
                accum += eLen;
            }

            var totalAB = adj[rootA][rootB];
            var lenA = Math.max(1e-5, distFromA);
            var lenB = Math.max(1e-5, totalAB - distFromA);

            var formatLabel = function(lbl) {
                var s = String(lbl);
                if (/[ (),:;[\]'"]/.test(s)) {
                    return "'" + s.replace(/'/g, "_") + "'";
                }
                return s;
            };

            var buildSubtree = function(node, parent) {
                var children = Object.keys(adj[node]).map(function(x) { return parseInt(x, 10); }).filter(function(nb) {
                    return nb !== parent;
                });
                if (children.length === 0) {
                    return formatLabel(tipLabels[node] || node);
                }
                var subStrs = children.map(function(ch) {
                    var chLen = Math.max(1e-5, adj[node][ch]);
                    return buildSubtree(ch, node) + ":" + chLen.toFixed(5);
                });
                return "(" + subStrs.join(",") + ")";
            };

            return "(" + buildSubtree(rootA, rootB) + ":" + lenA.toFixed(5) + "," + buildSubtree(rootB, rootA) + ":" + lenB.toFixed(5) + ");";
        },

        buildPhyloTreeMetadata: function() {
            var meta = {};
            var genomes = this.getAllGraphGenomes();
            var contigMap = (this.graphSummary && this.graphSummary.contig_map) ? this.graphSummary.contig_map : {};
            var nameMap = this.genomeNameMap || {};
            var hasNames = Object.keys(nameMap).length > 0;

            genomes.forEach(function(gid) {
                var gName = nameMap[gid] || gid;
                var cCount = Array.isArray(contigMap[gid]) ? contigMap[gid].length : 0;
                meta[gid] = {
                    "Genome Name": gName,
                    "Name [Contigs]": gName + (cCount > 0 ? (" [" + cCount + "c]") : "")
                };
            });
            return { metadata: meta, hasNames: hasNames };
        },

        updatePhyloTreeMetadata: function() {
            if (!this.phyloTree || typeof this.phyloTree.update_tip_metadata !== 'function') return;
            var mObj = this.buildPhyloTreeMetadata();
            this.phyloTree.update_tip_metadata(mObj.metadata, mObj.hasNames ? "Genome Name" : "ID");
        },

        initPhyloTree: function() {
            var PhyloTreeSvgClass = (PhyloTreeModule && PhyloTreeModule.PhyloTreeSvg) ? PhyloTreeModule.PhyloTreeSvg : window.PhyloTreeSvg;
            if (!this.treePane || !this.treePane.domNode || !PhyloTreeSvgClass) return;
            if (this.phyloTree) {
                try { this.phyloTree.destroy(); } catch (e) {}
                this.phyloTree = null;
            }

            var newick = (this.graphSummary && this.graphSummary.synteny_tree)
                ? this.graphSummary.synteny_tree
                : this.computeFallbackSyntenyNewick();

            var genomes = this.getAllGraphGenomes();
            if (!newick || newick === ";" || genomes.length === 0) {
                this.treePane.domNode.innerHTML = '<div style="padding:14px; color:#64748b; font-size:12px;">No genome tree available for this graph.</div>';
                return;
            }

            if (!this._treeClickMode) {
                this._treeClickMode = "path";
            }
            if (!this._treeOperatorMode) {
                this._treeOperatorMode = "union";
            }
            if (!Array.isArray(this._activeTreeBranchNodeIds)) {
                this._activeTreeBranchNodeIds = [];
            }

            // Build container layout inside this.treePane.domNode:
            // Top coordination control bar + flex child for PhyloTreeSvg
            var rootEl = this.treePane.domNode;
            rootEl.innerHTML =
                '<div style="display:flex; flex-direction:column; width:100%; height:100%; overflow:hidden; background:#fff;">' +
                    '<style>' +
                        '.phylotree .branch { fill: none; stroke-width: 2.2; stroke: #475569; cursor: pointer; }' +
                        '.phylotree .branch:hover { stroke-width: 3.2; stroke: #0284c7; }' +
                        '.phylotree.has_selection .branch:not(.branch_highlight) { stroke: #cbd5e1; }' +
                        '.phylotree path.branch_highlight { stroke: #1565c0 !important; stroke-width: 3.0; }' +
                        '.phylotree path.coalition_mark { cursor: pointer; stroke-width: 1.4; }' +
                        '.phylotree g.tip text { cursor: pointer; fill: #1e293b; stroke: none !important; font-weight: normal !important; }' +
                        '.phylotree.has_selection g.tip text:not(.branch_highlight):not(.tip_focus):not(.tip_highlight):not(.tip_search_hit) { fill: #94a3b8 !important; }' +
                        '.phylotree g.tip text:hover, .phylotree text.tip_highlight { fill: #0284c7 !important; stroke: none !important; text-decoration: underline; font-weight: normal !important; }' +
                        '.phylotree text.branch_highlight, .phylotree text.tip_focus { fill: #0369a1 !important; stroke: none !important; font-weight: normal !important; }' +
                        '.phylotree text.tip_search_hit { fill: #b45309 !important; stroke: none !important; font-weight: normal !important; text-decoration: underline; }' +
                    '</style>' +
                    '<div style="padding:7px 10px; background:#f1f5f9; border-bottom:1px solid #cbd5e1; flex-shrink:0;">' +
                        '<div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:5px;">' +
                            '<span style="font-weight:700; font-size:12px; color:#1e293b; letter-spacing:0.01em;">' +
                                '<i class="fa icon-sitemap" style="color:#1565c0; margin-right:5px;"></i>Pan-Synteny Tree ' +
                                '<span style="font-weight:600; color:#64748b; font-size:11px;">(' + genomes.length + ')</span>' +
                            '</span>' +
                            '<span style="display:inline-flex; align-items:center; gap:6px;">' +
                                '<a href="javascript:void(0)" id="gexfTreeClearBtn" style="display:none; font-size:11px; font-weight:700; color:#c62828; text-decoration:none; padding:1px 6px; background:#ffebee; border:1px solid #ef9a9a; border-radius:4px;" title="Clear active tree selection">[Clear]</a>' +
                                '<a href="javascript:void(0)" id="gexfTreeCollapseBtn" style="color:#475569; text-decoration:none; display:inline-flex; align-items:center; cursor:pointer;" title="Hide Tree Pane">' +
                                    '<i class="fa icon-chevron-circle-left" style="font-size:16px;"></i>' +
                                '</a>' +
                            '</span>' +
                        '</div>' +
                        '<div style="display:flex; align-items:center; gap:5px; font-size:11px; color:#334155;">' +
                            '<label for="gexfTreeClickMode" style="font-weight:600; white-space:nowrap;">Action:</label>' +
                            '<select id="gexfTreeClickMode" style="flex:1; min-width:0; padding:2px 5px; font-size:11px; border:1px solid #cbd5e1; border-radius:4px; background:#fff; color:#1e293b;">' +
                                '<option value="path"' + (this._treeClickMode === 'path' ? ' selected' : '') + '>Highlight Selection Path</option>' +
                                '<option value="filter"' + (this._treeClickMode === 'filter' ? ' selected' : '') + '>Isolate Selection (Filter)</option>' +
                                '<option value="unique"' + (this._treeClickMode === 'unique' ? ' selected' : '') + '>Select Unique Genes</option>' +
                                '<option value="core"' + (this._treeClickMode === 'core' ? ' selected' : '') + '>Select Core / Shared Genes</option>' +
                            '</select>' +
                        '</div>' +
                        '<div style="display:flex; align-items:center; justify-content:space-between; gap:5px; margin-top:5px; font-size:11px; color:#334155;">' +
                            '<div style="display:inline-flex; align-items:center; gap:4px;">' +
                                '<span style="font-weight:600; white-space:nowrap;">Mode:</span>' +
                                '<div style="display:inline-flex; border:1px solid #cbd5e1; border-radius:4px; overflow:hidden; background:#fff;">' +
                                    '<button type="button" id="gexfTreeOpUnion" title="Union (OR): highlight or select items present in ANY selected branch or tip" style="border:none; padding:2px 7px; font-size:10.5px; cursor:pointer; outline:none;">&#8746; Union</button>' +
                                    '<button type="button" id="gexfTreeOpIntersect" title="Intersection (AND): highlight or select items shared across ALL selected branches or tips (or across all tips of a single selected clade)" style="border:none; border-left:1px solid #cbd5e1; padding:2px 7px; font-size:10.5px; cursor:pointer; outline:none;">&#8745; Intersect</button>' +
                                '</div>' +
                            '</div>' +
                            '<span id="gexfTreeMultiBadge" style="font-size:10px; color:#64748b; white-space:nowrap;" title="Hold Cmd (Mac) or Ctrl/Shift (Win/Linux) while clicking tips or branches to combine multiple tree selections">&#8984;/Ctrl+Click multi</span>' +
                        '</div>' +
                        '<div id="gexfTreeContextStatus" style="margin-top:5px; font-size:10.5px; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="Click any tip or clade branch to coordinate with the graph (Cmd/Ctrl+Click to multi-select)">' +
                            'Click tip or branch (&#8984;/Ctrl+Click for multi-select)' +
                        '</div>' +
                    '</div>' +
                    '<div id="gexfPhyloTreeMount" style="flex:1; min-height:0; width:100%; position:relative; overflow:hidden;"></div>' +
                '</div>';

            var mountEl = rootEl.querySelector('#gexfPhyloTreeMount');
            var modeSelect = rootEl.querySelector('#gexfTreeClickMode');
            var opUnionBtn = rootEl.querySelector('#gexfTreeOpUnion');
            var opIntersectBtn = rootEl.querySelector('#gexfTreeOpIntersect');
            var clearBtn = rootEl.querySelector('#gexfTreeClearBtn');
            var collapseBtn = rootEl.querySelector('#gexfTreeCollapseBtn');

            if (modeSelect) {
                on(modeSelect, 'change', lang.hitch(this, function(evt) {
                    this._treeClickMode = evt.target.value || 'path';
                    if (Array.isArray(this._activeTreeBranchNodeIds) && this._activeTreeBranchNodeIds.length > 0 && this.phyloTree) {
                        this.applyTreeSelectionsAction(this._activeTreeBranchNodeIds);
                    }
                }));
            }
            if (opUnionBtn) {
                on(opUnionBtn, 'click', lang.hitch(this, function(evt) {
                    if (evt && evt.preventDefault) evt.preventDefault();
                    if (this._treeOperatorMode === 'union') return;
                    this._treeOperatorMode = 'union';
                    this.syncTreeOperatorUI();
                    if (Array.isArray(this._activeTreeBranchNodeIds) && this._activeTreeBranchNodeIds.length > 0 && this.phyloTree) {
                        this.applyTreeSelectionsAction(this._activeTreeBranchNodeIds);
                    }
                }));
            }
            if (opIntersectBtn) {
                on(opIntersectBtn, 'click', lang.hitch(this, function(evt) {
                    if (evt && evt.preventDefault) evt.preventDefault();
                    if (this._treeOperatorMode === 'intersection') return;
                    this._treeOperatorMode = 'intersection';
                    this.syncTreeOperatorUI();
                    if (Array.isArray(this._activeTreeBranchNodeIds) && this._activeTreeBranchNodeIds.length > 0 && this.phyloTree) {
                        this.applyTreeSelectionsAction(this._activeTreeBranchNodeIds);
                    }
                }));
            }
            if (clearBtn) {
                on(clearBtn, 'click', lang.hitch(this, function(evt) {
                    if (evt && evt.preventDefault) evt.preventDefault();
                    this.clearTreeCladeSelection(false);
                }));
            }
            if (collapseBtn) {
                on(collapseBtn, 'click', lang.hitch(this, function(evt) {
                    if (evt && evt.preventDefault) evt.preventDefault();
                    if (!this.treePane) return;
                    this.removeChild(this.treePane);
                    if (this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.ToggleTree && this.selectionActionBar._actions.ToggleTree.button) {
                        this.selectionActionBar._actions.ToggleTree.button.style.color = "";
                    }
                    this.resize();
                }));
            }

            this.syncTreeOperatorUI();

            var mObj = this.buildPhyloTreeMetadata();
            try {
                this.phyloTree = new PhyloTreeSvgClass(mountEl, {
                    newick: newick,
                    tip_metadata: mObj.metadata,
                    label_field: mObj.hasNames ? "Genome Name" : "ID",
                    title: false,
                    pan_zoom: true
                });
            } catch (err) {
                console.error("Failed to initialize PhyloTreeSvg:", err);
                mountEl.innerHTML = '<div style="padding:12px; color:#c62828; font-size:12px;">Error rendering tree: ' + err.message + '</div>';
                return;
            }

            // Tree -> Graph Event Listeners
            this.phyloTree.on('node-hover', lang.hitch(this, function(ev) {
                if (!this.phyloTree) return;
                if (ev && ev.on && ev.node_id) {
                    this._hoveredTreeNodeId = ev.node_id;
                    var hoverTips = this.phyloTree.get_descendant_tip_ids(ev.node_id);
                    this.phyloTree.highlight_tips(hoverTips);
                } else if (!ev || !ev.node_id || !this._hoveredTreeNodeId || this._hoveredTreeNodeId === ev.node_id) {
                    this._hoveredTreeNodeId = null;
                    this.phyloTree.highlight_tips(null);
                }
            }));

            var clearTreeHover = lang.hitch(this, function() {
                this._hoveredTreeNodeId = null;
                if (this.phyloTree && typeof this.phyloTree.highlight_tips === "function") {
                    this.phyloTree.highlight_tips(null);
                }
            });
            if (mountEl && mountEl.addEventListener) {
                mountEl.addEventListener('mouseleave', clearTreeHover);
            }
            if (this.phyloTree && this.phyloTree.svg && this.phyloTree.svg.addEventListener) {
                this.phyloTree.svg.addEventListener('mouseleave', clearTreeHover);
            }

            this.phyloTree.on('node-click', lang.hitch(this, function(ev) {
                if (!ev || !ev.node_id || !this.phyloTree) return;
                var tipIds = this.phyloTree.get_descendant_tip_ids(ev.node_id);
                if (!tipIds || tipIds.length === 0) return;

                var isAdditive = Boolean(
                    ev.additive ||
                    (ev.event && (ev.event.metaKey || ev.event.ctrlKey || ev.event.shiftKey))
                );
                var curIds = Array.isArray(this._activeTreeBranchNodeIds)
                    ? this._activeTreeBranchNodeIds.slice()
                    : (this._activeTreeBranchNodeId ? [this._activeTreeBranchNodeId] : []);

                if (isAdditive) {
                    var existingIdx = curIds.indexOf(ev.node_id);
                    if (existingIdx >= 0) {
                        curIds.splice(existingIdx, 1);
                    } else {
                        curIds.push(ev.node_id);
                    }
                } else {
                    if (curIds.length === 1 && curIds[0] === ev.node_id) {
                        curIds = [];
                    } else {
                        curIds = [ev.node_id];
                    }
                }

                if (curIds.length === 0) {
                    this.clearTreeCladeSelection(false);
                } else {
                    this.applyTreeSelectionsAction(curIds);
                }
            }));

            this.phyloTree.on('background-click', lang.hitch(this, function() {
                if ((Array.isArray(this._activeTreeBranchNodeIds) && this._activeTreeBranchNodeIds.length > 0) || this._activeTreeBranchNodeId) {
                    this.clearTreeCladeSelection(false);
                }
            }));

            // Only color the ActionBar TREE button if the tree pane is currently open
            var isTreeOpen = this.getChildren().some(function(c) { return this.treePane && c.id === this.treePane.id; }, this);
            if (this.selectionActionBar && this.selectionActionBar._actions && this.selectionActionBar._actions.ToggleTree && this.selectionActionBar._actions.ToggleTree.button) {
                this.selectionActionBar._actions.ToggleTree.button.style.color = isTreeOpen ? "#1565c0" : "";
            }

            this.syncGraphStateToTree();
        },

        resetTreeSelectionVisualsOnly: function() {
            this._activeTreeBranchNodeIds = [];
            this._activeTreeBranchNodeId = null;
            this._activeTreeCladeGenomes = null;
            this._activeTreeGroupCount = 0;
            this._treeStatusOverrideHtml = null;
            this._lastTreePathStats = null;
            this._lastTreeFilterNodeCount = null;
            this._hoveredTreeNodeId = null;
            if (this.phyloTree) {
                if (typeof this.phyloTree.highlight_tips === "function") {
                    this.phyloTree.highlight_tips(null);
                }
                if (typeof this.phyloTree.highlight_branches === "function") {
                    this.phyloTree.highlight_branches([]);
                } else {
                    this.phyloTree.highlight_branch(null);
                }
                if (typeof this.phyloTree.clear_node_marks === "function") {
                    this.phyloTree.clear_node_marks();
                }
            }
            var clearBtn = this.treePane && this.treePane.domNode ? this.treePane.domNode.querySelector('#gexfTreeClearBtn') : null;
            if (clearBtn) clearBtn.style.display = 'none';
            this.syncTreeOperatorUI();
        },

        syncTreeOperatorUI: function() {
            if (!this.treePane || !this.treePane.domNode) return;
            var rootEl = this.treePane.domNode;
            var opUnionBtn = rootEl.querySelector('#gexfTreeOpUnion');
            var opIntersectBtn = rootEl.querySelector('#gexfTreeOpIntersect');
            var badgeEl = rootEl.querySelector('#gexfTreeMultiBadge');
            var isIntersect = (this._treeOperatorMode === 'intersection');

            if (opUnionBtn) {
                opUnionBtn.style.background = !isIntersect ? '#1565c0' : '#ffffff';
                opUnionBtn.style.color = !isIntersect ? '#ffffff' : '#475569';
                opUnionBtn.style.fontWeight = !isIntersect ? '700' : '500';
            }
            if (opIntersectBtn) {
                opIntersectBtn.style.background = isIntersect ? '#7b1fa2' : '#ffffff';
                opIntersectBtn.style.color = isIntersect ? '#ffffff' : '#475569';
                opIntersectBtn.style.fontWeight = isIntersect ? '700' : '500';
            }
            if (badgeEl) {
                var selCount = Array.isArray(this._activeTreeBranchNodeIds) ? this._activeTreeBranchNodeIds.length : 0;
                var tipCount = Array.isArray(this._activeTreeCladeGenomes) ? this._activeTreeCladeGenomes.length : 0;
                if (selCount >= 2) {
                    badgeEl.innerHTML = selCount + ' sel &middot; ' + tipCount + ' tip' + (tipCount === 1 ? '' : 's');
                    badgeEl.style.color = isIntersect ? '#6a1b9a' : '#1e3a8a';
                    badgeEl.style.background = isIntersect ? '#f3e5f5' : '#dbeafe';
                    badgeEl.style.border = '1px solid ' + (isIntersect ? '#ce93d8' : '#93c5fd');
                    badgeEl.style.borderRadius = '9px';
                    badgeEl.style.padding = '0 6px';
                    badgeEl.style.fontWeight = '700';
                } else {
                    badgeEl.innerHTML = '&#8984;/Ctrl+Click multi';
                    badgeEl.style.color = '#64748b';
                    badgeEl.style.background = 'transparent';
                    badgeEl.style.border = 'none';
                    badgeEl.style.borderRadius = '0';
                    badgeEl.style.padding = '0';
                    badgeEl.style.fontWeight = 'normal';
                }
            }
        },

        applyTreeCladeAction: function(nodeId) {
            this.applyTreeSelectionsAction(nodeId ? [nodeId] : []);
        },

        applyTreeSelectionsAction: function(branchNodeIds) {
            if (!window.GexfJS || !GexfJS.params || !this.phyloTree) return;
            var rawIds = Array.isArray(branchNodeIds) ? branchNodeIds : (branchNodeIds ? [branchNodeIds] : []);

            var validGroups = [];
            var seenNodeId = {};
            var unionSet = {};
            var unionTips = [];

            rawIds.forEach(lang.hitch(this, function(nid) {
                if (!nid || seenNodeId[nid]) return;
                var tips = this.phyloTree.get_descendant_tip_ids(nid);
                if (!tips || tips.length === 0) return;
                seenNodeId[nid] = true;
                validGroups.push({ nodeId: nid, tips: tips });
                tips.forEach(function(gid) {
                    if (!unionSet[gid]) {
                        unionSet[gid] = true;
                        unionTips.push(gid);
                    }
                });
            }));

            if (validGroups.length === 0 || unionTips.length === 0) {
                this.clearTreeCladeSelection(false);
                return;
            }

            var validBranchIds = validGroups.map(function(g) { return g.nodeId; });
            this._activeTreeBranchNodeIds = validBranchIds;
            this._activeTreeBranchNodeId = validBranchIds[0];
            this._activeTreeCladeGenomes = unionTips.slice();
            this._activeTreeGroupCount = validGroups.length;
            this._treeStatusOverrideHtml = null;
            this._lastTreePathStats = null;
            this._lastTreeFilterNodeCount = null;

            this.phyloTree.set_node_states(null);
            this.phyloTree.set_tip_quantities(null);
            if (typeof this.phyloTree.highlight_branches === "function") {
                this.phyloTree.highlight_branches(validBranchIds);
            } else {
                this.phyloTree.highlight_branch(validBranchIds[0]);
            }
            this.phyloTree.set_focus_tips(unionTips);

            if (typeof this.phyloTree.set_node_marks === "function" && typeof this.phyloTree.clear_node_marks === "function") {
                if (validGroups.length >= 2) {
                    var markPalette = ['#1565c0', '#7b1fa2', '#00838f', '#ef6c00', '#2e7d32', '#c62828'];
                    var marks = validGroups.map(lang.hitch(this, function(grp, mIdx) {
                        var mColor = markPalette[mIdx % markPalette.length];
                        return {
                            node: grp.nodeId,
                            color: mColor,
                            selected: true,
                            title: 'Selection #' + (mIdx + 1) + ' (' + grp.tips.length + ' tip' + (grp.tips.length === 1 ? '' : 's') + ') — click diamond to remove',
                            action: lang.hitch(this, function() {
                                var nextIds = (this._activeTreeBranchNodeIds || []).filter(function(id) { return id !== grp.nodeId; });
                                if (nextIds.length === 0) {
                                    this.clearTreeCladeSelection(false);
                                } else {
                                    this.applyTreeSelectionsAction(nextIds);
                                }
                            })
                        };
                    }));
                    this.phyloTree.set_node_marks(marks);
                } else {
                    this.phyloTree.clear_node_marks();
                }
            }

            var clearBtn = this.treePane && this.treePane.domNode ? this.treePane.domNode.querySelector('#gexfTreeClearBtn') : null;
            if (clearBtn) clearBtn.style.display = 'inline-block';
            this.syncTreeOperatorUI();

            var toMap = function(arr) {
                var m = {};
                (arr || []).forEach(function(k) { m[k] = true; });
                return m;
            };

            var op = (this._treeOperatorMode === 'intersection') ? 'intersection' : 'union';
            var effectiveGroups = [];
            if (op === 'union') {
                effectiveGroups = [unionSet];
            } else if (validGroups.length >= 2) {
                effectiveGroups = validGroups.map(function(grp) { return toMap(grp.tips); });
            } else {
                effectiveGroups = validGroups[0].tips.map(function(gid) {
                    var m = {};
                    m[gid] = true;
                    return m;
                });
            }

            var matchesEffectiveGroups = function(gKeys) {
                if (!gKeys || gKeys.length === 0 || effectiveGroups.length === 0) return false;
                for (var gi = 0; gi < effectiveGroups.length; gi++) {
                    var grpMap = effectiveGroups[gi];
                    var hit = false;
                    for (var ki = 0; ki < gKeys.length; ki++) {
                        if (grpMap[gKeys[ki]]) {
                            hit = true;
                            break;
                        }
                    }
                    if (!hit) return false;
                }
                return true;
            };

            var getNodeGenomeKeys = function(n) {
                if (!n) return [];
                if (n.genomes && Object.keys(n.genomes).length > 0) {
                    return Object.keys(n.genomes);
                }
                if (n.featureMap) {
                    return Object.keys(n.featureMap).filter(function(k) {
                        return k !== 'info' && k !== 'md5' && k !== 'start' && k !== 'end';
                    });
                }
                return [];
            };

            var edgeGenomeAttrId = (GexfJS._edge_attr_value && GexfJS._edge_attr_value['genomes']) ? GexfJS._edge_attr_value['genomes'] : null;
            var getEdgeGenomeKeys = function(e) {
                if (!e) return [];
                if (e.genomes && Object.keys(e.genomes).length > 0) {
                    return Object.keys(e.genomes);
                }
                if (edgeGenomeAttrId !== null && e.attributes && e.attributes[edgeGenomeAttrId]) {
                    return String(e.attributes[edgeGenomeAttrId]).split(',').map(function(s) { return s.trim(); }).filter(Boolean);
                }
                return [];
            };

            var mode = this._treeClickMode || 'path';
            var selectionLabel;
            if (validGroups.length === 1) {
                if (unionTips.length === 1) {
                    var singleGid = unionTips[0];
                    selectionLabel = "Genome: " + ((this.genomeNameMap && this.genomeNameMap[singleGid]) ? this.genomeNameMap[singleGid] : singleGid);
                } else {
                    selectionLabel = "Tree Clade (" + unionTips.length + " genomes" + (op === 'intersection' ? ", \u2229 shared" : "") + ")";
                }
            } else {
                selectionLabel = "Tree " + (op === 'intersection' ? "Intersection \u2229" : "Union \u222a") +
                    " (" + validGroups.length + " selections, " + unionTips.length + " genomes)";
            }

            this._applyingTreeAction = true;
            try {
                if (mode === 'path') {
                    this.multiSelectedNodeIndices = [];
                    this._activeHighlightedPathKey = null;
                    GexfJS.params.currentNode = -1;
                    GexfJS.params.activeGenomeFilter = {};
                    GexfJS.params.activeGenomeGroupFilter = null;
                    GexfJS.params.activePhenomenon = null;
                    GexfJS.params.activeLocusIndex = -1;
                    GexfJS.params.activeSpecialtyLocusIndex = -1;
                    GexfJS.params.focusLocusActive = false;
                    GexfJS.params.specialtyLocusVisitActive = false;
                    GexfJS.params.focusedLocusNodes = {};
                    GexfJS.params.locusContigFilter = {};
                    GexfJS.params.anchorNodes = {};
                    GexfJS.params.referenceEdges = {};
                    GexfJS.params.dashedEdges = {};
                    GexfJS.params.cnvNodeBadges = {};
                    GexfJS.params.locusSpotlightActive = false;
                    GexfJS.params.locusNodeSpotlight = {};
                    GexfJS.params.locusEdgeSpotlight = {};

                    var _selfTree = this;
                    var matchedEdges = {};
                    var matchedEdgeDirs = {};
                    var matchedNodes = {};
                    var edgeList = (GexfJS.graph && Array.isArray(GexfJS.graph.edgeList)) ? GexfJS.graph.edgeList : [];
                    var nodeList = (GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) ? GexfJS.graph.nodeList : [];

                    edgeList.forEach(function(e) {
                        if (!e) return;
                        if (matchesEffectiveGroups(getEdgeGenomeKeys(e))) {
                            matchedEdges[e.id] = true;
                            matchedEdgeDirs[e.id] = _selfTree.computeEdgeDirMask(e, null, unionSet, null);
                            var sNode = nodeList[e.source];
                            var tNode = nodeList[e.target];
                            if (sNode) matchedNodes[sNode.id] = true;
                            if (tNode) matchedNodes[tNode.id] = true;
                        }
                    });
                    nodeList.forEach(function(n) {
                        if (!n) return;
                        if (matchesEffectiveGroups(getNodeGenomeKeys(n))) {
                            matchedNodes[n.id] = true;
                        }
                    });

                    var eCount = Object.keys(matchedEdges).length;
                    var nCount = Object.keys(matchedNodes).length;
                    GexfJS.params.activeEdges = matchedEdges;
                    GexfJS.params.activeEdgeDirs = matchedEdgeDirs;
                    GexfJS.params.referenceEdgeDirs = {};
                    GexfJS.params.activeNodes = matchedNodes;
                    GexfJS.params.path_active = (eCount > 0);
                    GexfJS.params.forceFadeEmptyHighlight = (eCount === 0 && nCount === 0);
                    GexfJS.params.currentHighlightName = selectionLabel;
                    this._lastTreePathStats = { edges: eCount, nodes: nCount };
                    this.rebuildPinnedElements();

                    if (eCount === 0 && nCount === 0) {
                        this._treeStatusOverrideHtml = '<span style="color:#c62828; font-weight:600;">Empty intersection (&cap;): 0 shared nodes/edges across ' +
                            (validGroups.length >= 2 ? (validGroups.length + ' selections') : (unionTips.length + ' tips')) + '.</span>';
                    }
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                    this.showDefaultSummary();
                } else if (mode === 'filter') {
                    this.multiSelectedNodeIndices = [];
                    GexfJS.params.currentNode = -1;
                    GexfJS.params.activeEdges = {};
                    GexfJS.params.activeEdgeDirs = {};
                    GexfJS.params.referenceEdgeDirs = {};
                    GexfJS.params.activeNodes = {};
                    GexfJS.params.path_active = false;
                    GexfJS.params.forceFadeEmptyHighlight = false;
                    this.rebuildPinnedElements();

                    GexfJS.params.activeGenomeFilter = jQuery.extend({}, unionSet);
                    GexfJS.params.activeGenomeGroupFilter = (op === 'intersection' && effectiveGroups.length > 1)
                        ? effectiveGroups
                        : null;

                    var fNodeList = (GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) ? GexfJS.graph.nodeList : [];
                    var fVisCount = 0;
                    fNodeList.forEach(function(n) {
                        if (n && matchesEffectiveGroups(getNodeGenomeKeys(n))) {
                            fVisCount++;
                        }
                    });
                    this._lastTreeFilterNodeCount = fVisCount;
                    if (fVisCount === 0) {
                        this._treeStatusOverrideHtml = '<span style="color:#c62828; font-weight:600;">Empty filter (&cap;): 0 shared nodes across ' +
                            (validGroups.length >= 2 ? (validGroups.length + ' selections') : (unionTips.length + ' tips')) + '.</span>';
                    }

                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                    this.showDefaultSummary();
                } else if (mode === 'unique' || mode === 'core') {
                    GexfJS.params.activeGenomeFilter = {};
                    GexfJS.params.activeGenomeGroupFilter = null;
                    GexfJS.params.currentNode = -1;
                    var matchedIndices = [];
                    var uNodeList = (GexfJS.graph && Array.isArray(GexfJS.graph.nodeList)) ? GexfJS.graph.nodeList : [];

                    uNodeList.forEach(function(n, idx) {
                        if (!n) return;
                        var gKeys = getNodeGenomeKeys(n);
                        if (gKeys.length === 0) return;

                        var gMap = {};
                        var inUnionCount = 0;
                        var outUnionCount = 0;
                        for (var i = 0; i < gKeys.length; i++) {
                            var gk = gKeys[i];
                            gMap[gk] = true;
                            if (unionSet[gk]) inUnionCount++;
                            else outUnionCount++;
                        }

                        if (mode === 'unique') {
                            // Absent outside the selected union AND matches active Union/Intersect operator across selected groups
                            if (inUnionCount > 0 && outUnionCount === 0 && matchesEffectiveGroups(gKeys)) {
                                matchedIndices.push(idx);
                            }
                        } else if (mode === 'core') {
                            if (op === 'intersection') {
                                // Strictly present in 100% of all selected tips across all selections
                                if (inUnionCount === unionTips.length) {
                                    matchedIndices.push(idx);
                                }
                            } else {
                                // Union of clade cores: present in 100% of the tips of at least one selected branch
                                var isCoreInAnyGroup = validGroups.some(function(grp) {
                                    return grp.tips.every(function(tid) { return Boolean(gMap[tid]); });
                                });
                                if (isCoreInAnyGroup) {
                                    matchedIndices.push(idx);
                                }
                            }
                        }
                    });

                    if (matchedIndices.length > 0) {
                        GexfJS.params.forceFadeEmptyHighlight = false;
                        this.multiSelectedNodeIndices = matchedIndices;
                        this.applyMultiNodeSelection();
                        GexfJS.params.currentHighlightName = selectionLabel + " \u2014 " + matchedIndices.length + (mode === 'unique' ? " Unique" : " Core") + " Nodes";
                        this.syncGraphStateToTree();
                    } else {
                        this.multiSelectedNodeIndices = [];
                        GexfJS.params.activeEdges = {};
                        GexfJS.params.activeNodes = {};
                        GexfJS.params.path_active = false;
                        GexfJS.params.forceFadeEmptyHighlight = true;
                        this.rebuildPinnedElements();
                        this._treeStatusOverrideHtml = '<span style="color:#c62828; font-weight:600;">No ' +
                            (mode === 'unique' ? 'unique' : 'core') + ' genes matched (' +
                            (op === 'intersection' ? '&cap; Intersect' : '&cup; Union') + ', ' + unionTips.length + ' tips).</span>';
                        if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                        this.showDefaultSummary();
                    }
                }
            } finally {
                this._applyingTreeAction = false;
            }
        },

        clearTreeCladeSelection: function(skipGraphReset) {
            this.resetTreeSelectionVisualsOnly();
            if (this.phyloTree) {
                this.phyloTree.set_focus_tips(null);
            }
            if (!skipGraphReset && window.GexfJS && GexfJS.params) {
                GexfJS.params.activeGenomeFilter = {};
                GexfJS.params.activeGenomeGroupFilter = null;
                GexfJS.params.forceFadeEmptyHighlight = false;
                window.displayNode(-1);
            }
        },

        syncGraphStateToTree: function() {
            if (!this.phyloTree || !window.GexfJS || !GexfJS.params) return;

            var statusEl = (this.treePane && this.treePane.domNode)
                ? this.treePane.domNode.querySelector('#gexfTreeContextStatus')
                : null;
            var allGenomes = this.getAllGraphGenomes();
            var params = GexfJS.params;

            // Always keep the tree free of overlapping quantity bubbles or state dots so all modes share one clean selection style
            this.phyloTree.set_node_states(null);
            this.phyloTree.set_tip_quantities(null);
            this.syncTreeOperatorUI();

            // If one or more branches/tips are explicitly selected on the tree, keep their uniform selection style across all 4 tree modes
            var selBranchCount = Array.isArray(this._activeTreeBranchNodeIds) ? this._activeTreeBranchNodeIds.length : (this._activeTreeBranchNodeId ? 1 : 0);
            if (selBranchCount > 0 && Array.isArray(this._activeTreeCladeGenomes) && this._activeTreeCladeGenomes.length > 0) {
                this.phyloTree.set_focus_tips(this._activeTreeCladeGenomes);
                if (statusEl) {
                    if (this._treeStatusOverrideHtml) {
                        statusEl.innerHTML = this._treeStatusOverrideHtml;
                    } else {
                        var mode = this._treeClickMode || 'path';
                        var opSym = (this._treeOperatorMode === 'intersection') ? '&cap;' : '&cup;';
                        var nTips = this._activeTreeCladeGenomes.length;
                        var prefix = selBranchCount >= 2
                            ? ('<b>' + selBranchCount + ' Selections (' + opSym + ', ' + nTips + ' tips):</b> ')
                            : ('<b>Clade (' + opSym + ', ' + nTips + ' tip' + (nTips === 1 ? '' : 's') + '):</b> ');

                        if (mode === 'unique' || mode === 'core') {
                            var nSel = Array.isArray(this.multiSelectedNodeIndices) ? this.multiSelectedNodeIndices.length : 0;
                            statusEl.innerHTML = prefix + nSel + ' ' + (mode === 'unique' ? 'unique' : 'core') + ' node(s)';
                        } else if (mode === 'filter') {
                            var fCnt = (typeof this._lastTreeFilterNodeCount === 'number') ? (this._lastTreeFilterNodeCount + ' node(s)') : (nTips + ' genome(s)');
                            statusEl.innerHTML = prefix + 'isolated ' + fCnt;
                        } else {
                            var pStats = this._lastTreePathStats;
                            var statTxt = pStats
                                ? (pStats.edges + ' edge(s), ' + pStats.nodes + ' node(s)')
                                : (nTips + ' genome path(s)');
                            statusEl.innerHTML = prefix + statTxt;
                        }
                    }
                }
                return;
            }

            // Helper to extract genome IDs currently highlighted via activeEdges / activeGenomeFilter
            var getPathFocusGenomes = function() {
                var focusSet = {};
                if (params.activeGenomeFilter && Object.keys(params.activeGenomeFilter).length > 0) {
                    Object.keys(params.activeGenomeFilter).forEach(function(g) { focusSet[g] = true; });
                }
                if (params.path_active && params.activeEdges && GexfJS.graph && GexfJS.graph.edgeLookup) {
                    var edgeIds = Object.keys(params.activeEdges);
                    var gCounts = {};
                    edgeIds.forEach(function(eid) {
                        var e = GexfJS.graph.edgeLookup[eid];
                        if (e && e.genomes) {
                            Object.keys(e.genomes).forEach(function(g) {
                                gCounts[g] = (gCounts[g] || 0) + 1;
                            });
                        }
                    });
                    var hlName = String(params.currentHighlightName || '');
                    if (/^(Genome|Genomes|Contig|Sequences|Selected Genomes|Selected Contigs|Tree )/i.test(hlName)) {
                        Object.keys(gCounts).forEach(function(g) { focusSet[g] = true; });
                    }
                }
                return Object.keys(focusSet);
            };

            // 1. SINGLE NODE SELECTED (Gene Family / Syntenic Node Inspection)
            if (typeof params.currentNode === 'number' && params.currentNode >= 0 && GexfJS.graph && GexfJS.graph.nodeList[params.currentNode]) {
                var node = GexfJS.graph.nodeList[params.currentNode];
                var fmap = node.featureMap || {};
                var presentGenomes = [];

                allGenomes.forEach(function(gid) {
                    var cMap = fmap[gid];
                    if (cMap && typeof cMap === 'object' && Object.keys(cMap).length > 0) {
                        presentGenomes.push(gid);
                    }
                });

                var pathFocus = getPathFocusGenomes();
                this.phyloTree.set_focus_tips(pathFocus.length > 0 ? pathFocus : presentGenomes);

                if (statusEl) {
                    statusEl.innerHTML = '<b>Node ' + (node.label || node.id) + ':</b> present in ' + presentGenomes.length + ' / ' + allGenomes.length + ' genomes';
                }
                return;
            }

            // 2. MULTI-NODE SELECTION (Box Select / Shift+Click / Paralog Family)
            if (Array.isArray(this.multiSelectedNodeIndices) && this.multiSelectedNodeIndices.length > 1 && GexfJS.graph && GexfJS.graph.nodeList) {
                var indices = this.multiSelectedNodeIndices;
                var mFocusSet = {};

                indices.forEach(function(idx) {
                    var n = GexfJS.graph.nodeList[idx];
                    if (!n || !n.featureMap) return;
                    Object.keys(n.featureMap).forEach(function(gid) {
                        if (gid === 'info') return;
                        var cMap = n.featureMap[gid];
                        if (cMap && typeof cMap === 'object' && Object.keys(cMap).length > 0) {
                            mFocusSet[gid] = true;
                        }
                    });
                });

                var mFocus = Object.keys(mFocusSet);
                var mPathFocus = getPathFocusGenomes();
                this.phyloTree.set_focus_tips(mPathFocus.length > 0 ? mPathFocus : mFocus);

                if (statusEl) {
                    statusEl.innerHTML = '<b>Selected (' + indices.length + ' nodes):</b> present in ' + mFocus.length + ' / ' + allGenomes.length + ' genomes';
                }
                return;
            }

            // 3. FOCUSED SPECIALTY LOCUS OR BIOLOGICAL PHENOMENON / LOCUS VIEW ACTIVE
            var specLociTree = Array.isArray(params.specialtyLoci) ? params.specialtyLoci : [];
            var specIdxTree = (typeof params.activeSpecialtyLocusIndex === 'number') ? params.activeSpecialtyLocusIndex : -1;
            if (specIdxTree >= 0 && specIdxTree < specLociTree.length) {
                var sLocTree = specLociTree[specIdxTree];
                var sSpotContigs = params.specialtySpotlightContigs || {};
                var sSpotGenomes = [];
                Object.keys(sSpotContigs).forEach(function(cid) {
                    var g = sLocTree.contigToGenome && sLocTree.contigToGenome[cid];
                    if (g && sSpotGenomes.indexOf(g) === -1) sSpotGenomes.push(g);
                });
                var sEvGenomes = Array.isArray(sLocTree.eventGenomes) ? sLocTree.eventGenomes : Object.keys(sLocTree.eventGenomes || {});
                var sFocusList = sSpotGenomes.length > 0 ? sSpotGenomes : sEvGenomes;
                this.phyloTree.set_focus_tips(sFocusList);

                if (statusEl) {
                    statusEl.innerHTML = '<b>Specialty Locus #' + (specIdxTree + 1) + ':</b> ' + sFocusList.length + ' carrier genome(s)';
                }
                return;
            }

            if (params.activePhenomenon && Array.isArray(params.phenomenonLoci)) {
                var loci = params.phenomenonLoci;
                var lIdx = (typeof params.activeLocusIndex === 'number') ? params.activeLocusIndex : -1;

                if (lIdx >= 0 && lIdx < loci.length) {
                    var loc = loci[lIdx];
                    var spotContigs = params.locusSpotlightContigs || {};
                    var spotGenomes = [];
                    Object.keys(spotContigs).forEach(function(cid) {
                        var g = loc.contigToGenome && loc.contigToGenome[cid];
                        if (g && spotGenomes.indexOf(g) === -1) spotGenomes.push(g);
                    });
                    var evGenomes = Array.isArray(loc.eventGenomes) ? loc.eventGenomes : Object.keys(loc.eventGenomes || {});
                    var focusList = spotGenomes.length > 0 ? spotGenomes : evGenomes;
                    this.phyloTree.set_focus_tips(focusList);

                    if (statusEl) {
                        statusEl.innerHTML = '<b>Locus #' + (lIdx + 1) + ':</b> ' + focusList.length + ' highlighted genome(s)';
                    }
                    return;
                } else {
                    var phenomGenomes = {};
                    loci.forEach(function(loc) {
                        var egArr = Array.isArray(loc.eventGenomes) ? loc.eventGenomes : Object.keys(loc.eventGenomes || {});
                        egArr.forEach(function(g) { phenomGenomes[g] = true; });
                    });
                    var pFocus = Object.keys(phenomGenomes);
                    this.phyloTree.set_focus_tips(pFocus.length > 0 ? pFocus : null);

                    if (statusEl) {
                        statusEl.innerHTML = '<b>' + (params.currentHighlightName || params.activePhenomenon) + ':</b> ' + pFocus.length + ' carrier genome(s)';
                    }
                    return;
                }
            }

            // Global Specialty Genes active (with no active phenomenon)
            if (specLociTree.length > 0) {
                var allSpecGenomes = {};
                specLociTree.forEach(function(sl) {
                    var seg = Array.isArray(sl.eventGenomes) ? sl.eventGenomes : Object.keys(sl.eventGenomes || {});
                    seg.forEach(function(g) { allSpecGenomes[g] = true; });
                });
                var sgFocus = Object.keys(allSpecGenomes);
                var sgPathFocus = getPathFocusGenomes();
                this.phyloTree.set_focus_tips(sgPathFocus.length > 0 ? sgPathFocus : (sgFocus.length > 0 ? sgFocus : null));
                if (statusEl) {
                    statusEl.innerHTML = '<b>Specialty Genes (' + specLociTree.length + ' loci):</b> ' + sgFocus.length + ' carrier genome(s)';
                }
                return;
            }

            // 4. DEFAULT SUMMARY VIEW (with optional active genome/contig path or filter focus)
            var focusTips = getPathFocusGenomes();
            this.phyloTree.set_focus_tips(focusTips.length > 0 ? focusTips : null);

            if (statusEl) {
                if (focusTips.length > 0) {
                    statusEl.innerHTML = '<b>Focused on Tree:</b> ' + focusTips.length + ' active genome(s)';
                } else {
                    statusEl.innerHTML = 'Click any tip or branch to coordinate with graph';
                }
            }
        },

        _layoutChildren: function() {
            this.inherited(arguments);
            this._syncPaneDimensions();
        },

        layout: function() {
            this.inherited(arguments);
            this._syncPaneDimensions();
        },

        _syncPaneDimensions: function() {
            if (!this.viewerPane || !this.viewerPane.domNode) return;

            var box = this.viewerPane.domNode.getBoundingClientRect();
            var footer = query(".WorkspaceController.dijitAlignBottom")[0];
            var footerHeight = footer ? domGeom.getMarginBox(footer).h : 0;
            var availH = window.innerHeight - box.top - footerHeight;

            if (availH > 0) {
                domStyle.set(this.viewerPane.domNode, "height", availH + "px");
                if (this.treePane && this.treePane.domNode) {
                    domStyle.set(this.treePane.domNode, "height", availH + "px");
                }

                var carte = document.getElementById("carte");
                if (carte && box.width > 0) {
                    carte.width = box.width;
                    carte.height = availH;
                }

                if (window.GexfJS && GexfJS.graphZone && box.width > 0) {
                    GexfJS.graphZone.width = box.width;
                    GexfJS.graphZone.height = availH;
                    if (GexfJS.oldParams) delete GexfJS.oldParams.zoomLevel;
                }
            }

            if (this.phyloTree && typeof this.phyloTree.resize === 'function') {
                try { this.phyloTree.resize(); } catch (e) {}
            }
        },

        resize: function(){
            this.inherited(arguments);
            this._syncPaneDimensions();
        }
    });
});
