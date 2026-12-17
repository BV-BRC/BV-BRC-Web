define([
   'dojo/_base/declare', 'dojo/_base/lang', 'dojo/_base/Deferred',
   'dojo/on', 'dojo/query', 'dojo/dom-class', 'dojo/dom-construct', 'dojo/dom-style', 'dojo/topic', 'dojo/aspect',
   './AppBase', 'dijit/form/CheckBox', 'dijit/Dialog', 'dijit/Tooltip',
   'dojo/text!./templates/TreeSort.html', 'dijit/form/Form',
   '../../util/PathJoin', '../../WorkspaceManager'
], function (
   declare, lang, Deferred,
   on, query, domClass, domConstruct, domStyle, Topic, aspect,
   AppBase, Checkbox, Dialog, Tooltip,
   Template, FormMixin, PathJoin, WorkspaceManager

) {

   // The result status of FASTA validation.
   const FastaStatus = Object.freeze({

      // The only successful validation status. Most of the expected number of isolates are valid.
      FASTA_IS_VALID: "FASTA_IS_VALID",

      // Not yet validated (the default status)
      NOT_YET_VALIDATED: "NOT_YET_VALIDATED",

      //--------------------------------------------------------------------------------
      // Failed validation states
      //--------------------------------------------------------------------------------

      EMPTY_FASTA: "EMPTY_FASTA",

      // Given the number of sequences and segments, the number of valid identifiers is fewer than expected.
      FEWER_ISOLATES_THAN_EXPECTED: "FEWER_ISOLATES_THAN_EXPECTED",

      // Identifier parsing error: The calculated identifier is only part of the actual identifier and isn't unique.
      IDS_WITH_DUPLICATE_SEGMENTS: "IDS_WITH_DUPLICATE_SEGMENTS",

      // Identifiers with invalid characters (for example, colons, parentheses, or commas) that FastTree can't handle.
      IDS_WITH_INVALID_CHARACTERS: "IDS_WITH_INVALID_CHARACTERS",

      // Identifier parsing error: Many of the identifiers only had a sequence for a single segment, so
      // we probably included too much text in the calculated identifier.
      IDS_WITH_ONE_SEGMENT: "IDS_WITH_ONE_SEGMENT",

      IDS_WITH_TOO_FEW_SEGMENTS: "IDS_WITH_TOO_FEW_SEGMENTS",

      // Not enough isolates for an analysis (minimum = 10)
      NOT_ENOUGH_ISOLATES_FOR_ANALYSIS: "NOT_ENOUGH_ISOLATES_FOR_ANALYSIS",

      // No valid isolates were found.
      NO_VALID_ISOLATES: "NO_VALID_ISOLATES",

      // No valid sequences were found.
      NO_VALID_SEQUENCES: "NO_VALID_SEQUENCES"
   })

   // Valid segment names, some of which will be replaced by a standard segment name.
   const AcceptedSegments = ["PB2", "PB1", "PA", "HA", "NP", "NA", "M", "M1", "M2", "MP", "NS", "NS1", "NS2", "NEP"];

   // If any of these segments are encountered, they will be replaced with a normalized, standard segment name.
   const SegmentAliases = ["M1", "M2", "MP", "NS1", "NS2", "NEP"];

   // The "standard" segment names prefered by BV-BRC.
   const StandardSegments = ["PB2", "PB1", "PA", "HA", "NP", "NA", "M", "NS"];

   // An identifier's status when evaluated.
   const IdentifierStatus = Object.freeze({
      ID_WITH_DUPLICATE_SEGMENTS: "ID_WITH_DUPLICATE_SEGMENTS",
      ID_WITH_INVALID_CHARACTERS: "ID_WITH_INVALID_CHARACTERS",
      ID_WITH_NOT_ENOUGH_SEGMENTS: "ID_WITH_NOT_ENOUGH_SEGMENTS",
      ID_WITH_ONE_SEGMENT: "ID_WITH_ONE_SEGMENT",
      ID_WITH_SPACES: "ID_WITH_SPACES",
      VALID_ID: "VALID_ID"
   })

   // Types of identifiers that can be used in the headers/deflines of an uploaded FASTA file.
   const IdentifierType = Object.freeze({

      // A GISAID identifier that starts with "EPI_ISL_" followed by one or more digits.
      EPI_ISL: "EPI_ISL",

      // Everything before the first space in the FASTA header.
      FastaID: "FastaID",

      // Everything before the first pipe (|) in the FASTA header.
      PrePipe: "PrePipe",

      SequenceID: "SequenceID",

      // A strain name that starts with a letter A-D followed by 3 or more fragments separated by slashes and followed by a pipe.
      StrainName: "StrainName",

      Unknown: "Unknown"
   });

   // An "enum" for inference methods
   const InferenceMethod = Object.freeze({
      Local: "local",
      MinCut: "mincut"
   })

   // Options for the inference method control.
   const InferenceMethodOptions = [
      { value: InferenceMethod.Local, label: "local (default)" },
      { value: InferenceMethod.MinCut, label: "mincut" }
   ]

   // An "enum" for input sources
   const InputSource = Object.freeze({
      FastaFileID: "fasta_file_id",
      GenomeGroup: "genome_group"
      // TODO: Other sources will be added in a future release.
   })

   // An "enum" for match types
   const MatchType = Object.freeze({
      Default: "default",
      EPI: "epi",
      Regex: "regex",
      Strain: "strain"
   });

   // An "enum" for reference tree inference.
   const RefTreeInference = Object.freeze({
      FastTree: "FastTree",
      IQTree: "IQTree"
   })

   // Options for the ref tree inference control.
   const RefTreeInferenceOptions = [
      { value: RefTreeInference.FastTree, label: `FastTree` },
      { value: RefTreeInference.IQTree, label: `IQ-Tree` }
   ]

   // TODO: This could be expanded to include other segmented viruses.
   const SegmentedViruses = {
      influenza: {
         segments: [
            { name: "PB2", isDefault: false },
            { name: "PB1", isDefault: false },
            { name: "PA", isDefault: false },
            { name: "HA", isDefault: true },
            { name: "NP", isDefault: false },
            { name: "NA", isDefault: false },
            { name: "M", isDefault: false },
            { name: "NS", isDefault: false }
         ]
      }
   }

   // A binary mask that represents segments associated with an isolate.
   const SegmentMask = Object.freeze({
      "PB2": 0b10000000,
      "PB1": 0b01000000,
      "PA":  0b00100000,
      "HA":  0b00010000,
      "NP":  0b00001000,
      "NA":  0b00000100,
      "M":   0b00000010,
      "NS":  0b00000001
   })

   // A valid isolate identifier and the FASTA header where it was parsed. This will be displayed in the
   // summary of FASTA validation results.
   class ExampleHeader {
      constructor(header_, identifierType_, validIdentifier_) {
         this.header = header_;
         this.identifierType = identifierType_;
         this.validIdentifier = validIdentifier_;
      }
   }

   // Metadata for FASTA file validation.
   class FastaValidation {

      // C-tor
      constructor() {

         // Most of these counts are populated while iterating over FASTA headers, but "expectedIsolates" is
         // calculated after all headers have been parsed.
         this.counts = {

            // The number of isolates expected based on the number of sequences and segments in the FASTA.
            expectedIsolates: 0,

            // The number of sequences with an invalid or missing date.
            invalidDates: 0,

            // The number of sequences with an invalid or missing segment.
            invalidSegments: 0,

            // The total number of invalid sequences (headers) in the FASTA.
            invalidSequences: 0,

            // The total number of sequences (headers) in the FASTA.
            totalSequences: 0,

            // The total number of valid sequences (headers) in the FASTA.
            validSequences: 0
         }

         // This will be populated after isolate maps have been evaluated.
         this.evaluation = null;

         this.exampleHeaders = new Map();

         // The identifier type of the isolate map with the best evaluation.
         this.identifierType = IdentifierType.Unknown;

         // This is populated based on the isolate map with the best evaluation.
         this.isValid = false;

         // What populates these?
         this.errors = [];
         this.messages = [];

         // Invalid isolates at or below this number will be ignored. This is determined by the
         // number of expected isolates in the FASTA and the "FASTA error threshold" setting.
         this.maxInvalidIsolates = 0;

         // The number of correct/valid isolates must be greater than or equal to this number. This is
         // determined by the number of expected isolates in the FASTA and the "FASTA error threshold" setting.
         this.minimumValidIsolates = 0;

         // The match type is used by TreeSort to determine the regex used to find identifiers in the FASTA.
         // It also determines how the regex attribute is populated.
         this.matchType = MatchType.Default;
         this.regex = null;

         // All non-standard segment names found in the FASTA headers.
         this.segmentAliases = new Set();

         // All segment names found in the FASTA headers.
         this.segments = new Map();

         this.status = FastaStatus.NOT_YET_VALIDATED;
      }

      // Add what will be a single instance with this identifier type.
      addExampleHeader(header_, identifierType_, validIdentifier_) {

         if (!header_ || !identifierType_ || !validIdentifier_) { return; }
         if (this.exampleHeaders.has(identifierType_)) { return; }

         this.exampleHeaders.set(identifierType_, new ExampleHeader(header_, identifierType_, validIdentifier_));
      }
   }

   // The result of evaluating a non-empty isolate map with a specific identifier type.
   class IdentifierEvaluation {

      constructor(identifierType_) {

         // Identifiers with a sequence for all segments found in the FASTA file.
         this.correctSegments = 0;

         // The ratio of correct/valid isolates to the expected isolate count.
         this.correctVsExpected = 0.0;

         // Identifiers with multiple sequences for the same segment(s).
         this.duplicateSegments = 0;

         // Some example identifiers.
         this.exampleIdentifiers = new Map();

         // Identifiers that have invalid characters.
         this.idsWithInvalidCharacters = 0;

         // Identifiers that contain spaces.
         this.idsWithSpaces = 0;

         // Identifiers that don't have a sequence for all segments found in the FASTA file.
         this.notEnoughSegments = 0;

         // Identifiers that only have a sequence for a single segment.
         this.onlyOneSegment = 0;

         this.identifierType = identifierType_ || IdentifierType.Unknown;
         this.isValid = false;
         this.status = FastaStatus.NOT_YET_VALIDATED;

         // Testing an idea...
         this.segmentBins = new Map();
      }
   }


   return declare([AppBase], {

      //----------------------------------------------------------------------------------------------------------------------------
      // Application settings
      //----------------------------------------------------------------------------------------------------------------------------
      appBaseURL: "TreeSort",
      applicationDescription: "The TreeSort tool infers both recent and ancestral reassortment events along the branches of a phylogenetic " +
         "tree of a fixed genomic segment. It uses a statistical hypothesis testing framework to identify branches where reassortment with " +
         "other segments has occurred and reports these events.",
      applicationHelp: "quick_references/services/treesort_service.html",
      applicationLabel: "TreeSort",
      applicationName: "TreeSort",
      baseClass: "TreeSort",
      defaultPath: "",
      demo: false,
      form_flag: false, // This is something related to intakeRerunForm
      pageTitle: "TreeSort Service | BV-BRC",
      requireAuth: true,
      templateString: Template,
      tutorialLink: "tutorial/treesort/treesort.html",
      videoLink: "",

      // An example FASTA header and highlighted identifier for every match type that found an identifier in the FASTA headers.
      matchTypeExamples: {},

      // Settings and constants used by FASTA file validation.
      settings: {

         // When considering edge cases after parsing the FASTA for isolate names, this threshold determines
         // whether to attribute discrepancies to (minor) user error or a (serious) parsing error.
         // Note that this value's range is [0.0, 1.0]
         FASTA_ERROR_THRESHOLD: 0.9,

         // The maximum number of FASTA errors or warnings to display.
         MAX_FASTA_MESSAGES_TO_DISPLAY: 10,

         // The minimum number of isolates required to run TreeSort.
         MIN_ISOLATE_COUNT: 10
      },

      // JavaScript regular expressions used for FASTA header validation.
      REGEX_JS: {

         BV_BRC_SEQUENCE_ID: /(\d+(?:\.\d+)?)\.con\.\d+/, // TODO: test this!!!

         // Either 1) a date with a 4 digit year and 1 or 2 digit month and day or 2) a 4 digit year.
         DATE: /\|\s*((?:[0-9]{1,2}-[0-9]{1,2}-(?:[0-9]{4}|[0-9]{2})|(?:[0-9]{4}|[0-9]{2})-[0-9]{1,2}-[0-9]{1,2}|[0-9]{4}))/,

         // An identifier after the > and before whitespace (a correctly-formatted FASTA header).
         // NOTE: I think this corresponds to TreeSort's default match type.
         FASTA_ID: /^>([^|\s]+)/,

         // A GISAID identifier that starts with "EPI_ISL_" followed by one or more digits. This corresponds to
         // TreeSort's "epi" match type.
         EPI_ISL: /EPI_ISL_\d+/i,

         // FastTree doesn't support these characters in a FASTA header identifier.
         INVALID_IDENTIFIER_CHARACTERS: /[:\(\),]/,  // /[:,()]/.test("hello, world");

         // An identifier that includes everything before the first | or whitespace.
         PRE_PIPE_ID: /^>([^|\s]+)/,

         // The segment name within pipes
         SEGMENT: /\|\s*([A-Za-z]{2}[0-9]?)\s*\|/,

         // An identifier that starts with a letter A-D followed by 3 or more fragments separated by slashes and followed by a pipe.
         // Note that this whitespace in the strain name should be detected but not allowed.
         STRAIN_NAME_ID: /([A-D](?:\/[^/|]+){3,})(?=\|)/i
      },

      // Python regular expressions sent to TreeSort that correspond to the JavaScript regular expressions.
      // Note that backslashes are escaped so App-TreeSort.pl won't complain.
      REGEX_PYTHON: {

         BV_BRC_SEQUENCE_ID: "\\d+(?:\\.\\d+)?(?=\\.con\\.\\d+)",

         // An identifier that includes everything before the first |.
         PRE_PIPE_ID: "^([^|\\s]+)"
      },

      // The results of validating the FASTA input file.
      fastaValidation: null,

      // Created per instance in postCreate; required fields stay required during initialization.
      validationContext: null,

      // TODO: A future version can use this variable to lookup different segments in the SegmentedViruses JSON.
      virusTaxon: "influenza",

      // This is set by createSegmentControls().
      defaultRefSegment: null,

      displayDefaults: true,

      //----------------------------------------------------------------------------------------------------------------------------
      // Data
      //----------------------------------------------------------------------------------------------------------------------------
      inputSource: InputSource.FastaFileID, // The default input source

      //----------------------------------------------------------------------------------------------------------------------------
      // References to HTML elements/controls
      //----------------------------------------------------------------------------------------------------------------------------

      // The "advanced options" container and control.
      advancedOptionsContainerEl: null,
      advancedOptionsControlEl: null,

      cladesPathEl: null,
      deviationEl: null,
      equalRatesEl: null,

      // FASTA file ID elements
      fastaFileIdEl: null,
      fastaFileIdPanelEl: null,
      fastaFileIdMessageEl: null,

      // A panel that displays the summary of FASTA validation.
      fastaValidationPanelEl: null,

      // Inference method elements
      inferenceMethodEl: null,
      inferenceMethodMessageEl: null,

      // Match regex elements
      matchRegexEl: null,
      //matchRegexContainerEl: null,

      // Match type element
      matchTypeEl: null,

      // "No collapse" element
      noCollapseEl: null,

      // Output filename element
      outputFileEl: null,
      outputFileMessageEl: null,

      // Output path element
      outputPathEl: null,
      outputPathMessageEl: null,

      // P-value elements
      pValueEl: null,
      pValueMessageEl: null,

      // Reference segment element
      refSegmentEl: null,
      refSegmentMessageEl: null,

      // Reference tree inference element
      refTreeInferenceEl: null,

      // Segments elements
      segmentsContainerEl: null,
      segmentsMessageEl: null,

      // The segment checkbox elements.
      segmentCheckboxes: [],

      postCreate: function () {
         this.validationContext = { isSuspended: true, touched: new Set(), submitted: false };
         this._fastaValidationRequest = 0;
         this._validatedFastaPath = "";
         this._fastaValidationPending = false;
         this._fastaErrorMessage = "";
         this.resetValidatedFASTA();
         this.inherited(arguments);
         if (!this.fastaFileIdEl) { return; } // The unauthenticated view uses AppLogin.html.

         // Adapt only this form's widget instances. Shared selector behavior remains unchanged elsewhere.
         this.getValidationFields().forEach(field_ => {
            const widget = field_.widget;
            const input = widget.searchBox || widget;
            if (widget.searchBox) {
               this.own(aspect.around(widget, "isValid", () => () => this.workspaceSelectionResult(widget, "a valid workspace item").isValid));
               this.own(aspect.around(widget, "validate", () => () => {
                  const valid = this.workspaceSelectionResult(widget, "a valid workspace item").isValid;
                  this.validate();
                  return valid;
               }));
            }
            // FilteringSelect and NumberTextBox also validate themselves after asynchronous updates.
            this.own(aspect.after(input, "validate", () => { this.validate(); }, true));
            this.own(on(widget.domNode, "focusout", event_ => {
               if (!this.validationContext.isSuspended && !widget.domNode.contains(event_.relatedTarget)) {
                  this.validationContext.touched.add(field_.name);
                  this.validate();
               }
            }));
            this.own(on(widget.domNode, "input", () => { this.validate(); }));
         });
      },

      restoreSegmentControls: function () {
         const fastaMode = this.inputSource === InputSource.FastaFileID;
         const validated = fastaMode && this.fastaValidation.isValid;
         this.segmentCheckboxes.forEach(checkbox_ => {
            const available = !validated || this.fastaValidation.segments.has(checkbox_.get("name"));
            checkbox_.set("disabled", !available);
            checkbox_.set("checked", available);
         });
         if (validated) {
            this.updateSegmentOptions();
         } else {
            this.refSegmentEl.set("options", this.getSegmentOptions());
            this.refSegmentEl.set("value", this.defaultRefSegment);
         }
      },

      resumeValidation: function () {

         if (this._resumeValidationHandle) {
            this._resumeValidationHandle.remove();
         }

         // Dijit defers onChange notifications. Resume after the default/rerun assignments settle.
         this._resumeValidationHandle = this.defer(() => {
            this._resumeValidationHandle = null;
            this.validationContext.isSuspended = false;
            this.validate();
         }, 0);
      },


      // Dynamically generate segment controls and add them to the page.
      createSegmentControls: function () {

         // Validate the reference to the container element.
         if (!this.segmentsContainerEl) { throw new Error("Invalid segments container element"); }

         const segments = SegmentedViruses[this.virusTaxon].segments;
         if (!segments) { throw new Error("Invalid virus segment data"); }

         this.segmentCheckboxes = [];

         segments.forEach((segment_, index_) => {

            // If this is the default segment, set the corresponding member attribute.
            if (segment_.isDefault) { this.defaultRefSegment = segment_.name; }

            const segmentControl = document.createElement("div");
            segmentControl.className = "treesort--segment-control";
            segmentControl.setAttribute("data-index", `${index_}`);

            // Create a checkbox for a segment and add its DOM element to the page.
            const checkbox = new Checkbox({
               id: `segmentCheckbox_${index_}`,
               name: segment_.name,
               checked: true,
               onClick: this.handleSegmentChange.bind(this),
               value: segment_.name
            })

            // Add the index as a custom attribute on the Checkbox's DOM element.
            checkbox.domNode.setAttribute("data-index", `${index_}`);

            // Add the checkbox to the control.
            segmentControl.appendChild(checkbox.domNode);

            // Initialize the checkbox dijit widget.
            checkbox.startup();

            // Add the widget to the array of segment checkbox references.
            this.segmentCheckboxes.push(checkbox);

            // Create a label element and add it to the page.
            const label = document.createElement("label");
            label.setAttribute("for", `segmentCheckbox_${index_}`);
            label.innerHTML = segment_.name;

            // Add the label to the control.
            segmentControl.appendChild(label);

            // Add the control to the parent container.
            this.segmentsContainerEl.appendChild(segmentControl);
         })
      },


      // Create a summary of FASTA file validation.
      createSummary() {

         // Provide an alias for the evaluation for easier reading.
         const evaluation = this.fastaValidation.evaluation;
         if (!evaluation) {
            return `<div class="treesort--validation-summary">
               <div class="treesort--validation-title treesort--error">Errors were found in the FASTA file</div>
               <div class="treesort--validation-description">The FASTA file could not be evaluated due to an unknown error</div>
            </div>`
         }

         //let html = "";
         let invalidPercentage = NaN;
         let message = null;

         // A summary of results that will be formatted as bullet points.
         let summary = [];
         let summaryHTML = "";

         //------------------------------------------------------------------------------------------------------------------------------------------
         // The number of valid isolates found in the file.
         //------------------------------------------------------------------------------------------------------------------------------------------
         if (evaluation.correctSegments === 1) {
            summary.push("Only 1 valid isolate was found");
         } else if (evaluation.correctSegments > 1) {
            summary.push(`${evaluation.correctSegments.toLocaleString("en-US")} valid isolates were found`);
         }

         // Are there too many invalid dates to ignore?
         if (this.fastaValidation.counts.invalidDates > this.fastaValidation.minimumValidIsolates) {
            invalidPercentage = Math.floor(this.fastaValidation.counts.invalidDates / this.fastaValidation.counts.totalSequences) * 100;
            if (invalidPercentage > 0) {
               summary.push(`${invalidPercentage}% of sequences had missing or invalid dates.`);
            }
         }

         // Are there too many invalid segments to ignore?
         if (this.fastaValidation.counts.invalidSegments > this.fastaValidation.minimumValidIsolates) {
            invalidPercentage = Math.floor(this.fastaValidation.counts.invalidSegments / this.fastaValidation.counts.totalSequences) * 100;
            if (invalidPercentage > 0) {
               summary.push(`${invalidPercentage}% of sequences had missing or invalid segments.`);
            }
         }

         //------------------------------------------------------------------------------------------------------------------------------------------
         // If an identifier type was found, mention it in the summary.
         //------------------------------------------------------------------------------------------------------------------------------------------
         if (this.fastaValidation.identifierType && evaluation.correctSegments > 0) {

            // Highlight the identifier in the header it came from.
            let exampleHeader = this.formatExampleHeader(this.fastaValidation.identifierType);

            let idDescription = null;

            switch (this.fastaValidation.identifierType) {
               case IdentifierType.EPI_ISL:
                  idDescription = "GISAID (EPI_ISL_XXX) identifiers";
                  break;
               case IdentifierType.fastaID:
                  idDescription = "standard FASTA identifiers (everything to the left of the first space)";
                  break;
               case IdentifierType.PrePipe:
                  idDescription = "all text before the first pipe symbol as identifiers";
                  break;
               case IdentifierType.SequenceID:
                  idDescription = "BV-BRC sequence IDs as identifiers";
                  break;
               case IdentifierType.StrainName:
                  idDescription = "Influenza strain names as identifiers";
                  break;
            }

            if (idDescription) {
               if (exampleHeader) { idDescription += `. ${exampleHeader}`; } // For example: <span class="treesort--fasta-header">${exampleIdentifier}</span>
               summary.push(`Isolates appear to have ${idDescription}`)
            }
         } else {
            summary.push("We were unable to find valid isolate identifiers (see issues below).")
         }

         if (this.fastaValidation.segments && this.fastaValidation.segments.size > 0) {

            message = `The FASTA contains sequences for segments ${this.formatArrayAsDelimitedList([...this.fastaValidation.segments.keys()])}`;
            if (evaluation.segmentBins.size > 1) {
               message += ` but not all isolates have sequences for every segment`;
            }
            summary.push(message);
         }

         // The expected number of isolates
         if (evaluation.correctSegments < this.fastaValidation.counts.expectedIsolates) {
            summary.push(`Note: ${this.fastaValidation.counts.expectedIsolates.toLocaleString("en-US")} isolates were expected based on the total number of
               sequences (${this.fastaValidation.counts.totalSequences}) and segments (${this.fastaValidation.segments.size}).`);
         }

         if (this.fastaValidation.segmentAliases.size > 0) {
            const aliases = Array.from(this.fastaValidation.segmentAliases.keys());
            summary.push(`The following segment name(s) will be normalized: ${this.formatArrayAsDelimitedList(aliases)}`);
         }

         // Convert the summary array to an unordered list.
         if (summary.length > 0) {
            summaryHTML = `<ul class=\"treesort--validation-list\">${summary.map(item => `<li>${item}</li>`).join("")}</ul>`;
         }


         //------------------------------------------------------------------------------------------------------------------------------------------
         // The list of issues
         //------------------------------------------------------------------------------------------------------------------------------------------
         let example = null;
         let intro = "";
         let issues = []
         let issuesHTML = "";


         if (evaluation.idsWithInvalidCharacters > 0) {

            // Is there an example identifier?
            example = this.getExampleIdentifier(IdentifierStatus.ID_WITH_INVALID_CHARACTERS);

            // Format an introduction about the number of related isolates.
            intro = this.formatSingularOrPlural(evaluation.idsWithInvalidCharacters, "isolates", "isolate");

            // Update the issues array.
            issues.push(`${intro} with invalid characters in the identifier (":", ",", "(", or ")").${example}`);
         }

         if (evaluation.duplicateSegments > 0) {
            example = this.getExampleIdentifier(IdentifierStatus.ID_WITH_DUPLICATE_SEGMENTS);
            intro = this.formatSingularOrPlural(evaluation.duplicateSegments, "isolates", "isolate");
            issues.push(`${intro} with multiple sequences for the same segment.${example}`);
         }

         if (evaluation.idsWithSpaces > 0) {
            example = this.getExampleIdentifier(IdentifierStatus.ID_WITH_SPACES);
            intro = this.formatSingularOrPlural(evaluation.idsWithSpaces, "isolates", "isolate");
            issues.push(`${intro} with whitespace in the identifier.${example}`);
         }

         if (evaluation.notEnoughSegments > 0) {
            example = this.getExampleIdentifier(IdentifierStatus.ID_WITH_NOT_ENOUGH_SEGMENTS);
            intro = this.formatSingularOrPlural(evaluation.notEnoughSegments, "isolates", "isolate");
            issues.push(`${intro} missing sequences for some of the segments.${example}`);
         }

         if (evaluation.onlyOneSegment > 0) {
            example = this.getExampleIdentifier(IdentifierStatus.ID_WITH_ONE_SEGMENT, "<br/>An example isolate is ");
            intro = this.formatSingularOrPlural(evaluation.onlyOneSegment, "isolates", "isolate");
            issues.push(`${intro} only had a sequence for a single segment. This usually indicates that too much of the header text was used as the identifier.${example}`);
         }

         if (evaluation.segmentBins.size > 1) {
            let segmentTable = this.formatSegmentBins(evaluation.segmentBins) || "";
            issues.push(`Not all isolates have sequences for the same segments, and there are ${evaluation.segmentBins.size} different combinations of segment sequences.${segmentTable}`);
         }

         // Add the issue list items to as an unordered list.
         if (issues.length > 0) {
            issuesHTML = `<br/><div class="treesort--validation-title">Potential issues</div>` +
               `<ul class=\"treesort--validation-list\">${issues.map(item => `<li>${item}</li>`).join("")}</ul>`;
         }

         let description = "";

         switch (this.fastaValidation.status) {

            case FastaStatus.EMPTY_FASTA:
               description = "The FASTA file is empty."
               break;

            case FastaStatus.FASTA_IS_VALID:
               description = ""; //"The FASTA file was successfully validated";
               break;

            case FastaStatus.FEWER_ISOLATES_THAN_EXPECTED:
               description = "The number of valid isolates is fewer than expected given the number of sequences and segments";
               break;

            // Identifier parsing error: What it thinks is the identifier is only part of it and isn't unique.
            case FastaStatus.IDS_WITH_DUPLICATE_SEGMENTS:
               description = `There was a problem parsing the identifiers in the FASTA headers. It appears that not enough text was included in the
                  selected identifiers, so sequences with similar identifiers can appear to have multiple sequences for the same identifier and segment.
                  For example: If a FASTA file contains HA and NA sequences for isolates "A/New York/1989" and "A/New Jersey/1942" (4 sequences total), "A/New" will be
                  interpreted as the only identifier and have 2 HA sequences and 2 NA sequences.`;
               break;

            case FastaStatus.IDS_WITH_INVALID_CHARACTERS:
               description = `Isolate identifiers contained invalid characters: ":", ",", "(", or ")".`
               break;

            // Strain name parsing error: We probably used too much of the header as the strain name.
            case FastaStatus.IDS_WITH_ONE_SEGMENT:
               let percent = Math.floor(this.settings.FASTA_ERROR_THRESHOLD * 100);
               description = `Since less than ${percent}% of the identifiers had sequences for all segments, there might have been a problem
                  parsing the identifiers in the FASTA headers.`
               break;

            // Not enough identifiers for an analysis.
            case FastaStatus.NOT_ENOUGH_ISOLATES_FOR_ANALYSIS:
               description = `TreeSort requires at least ${this.settings.MIN_ISOLATE_COUNT} isolates for analysis, but `;
               if (this.fastaValidation.evaluation.correctSegments === 0) {
                  description += "no valid isolates were found.";
               } else if (this.fastaValidation.evaluation.correctSegments === 1) {
                  description += `only 1 valid isolate was found.`
               } else {
                  description += `only ${this.fastaValidation.evaluation.correctSegments} valid isolates were found.`
               }
               break;

            case FastaStatus.NO_VALID_ISOLATES:
               description = "No valid isolates were found."
               break;

            case FastaStatus.NO_VALID_SEQUENCES:
               description = "No valid sequences were found."
               break;

            case FastaStatus.NOT_YET_VALIDATED:
               description = "An unknown error occurred and the FASTA file has not yet been evaluated.";

            default:
               description = `FASTA validation status ${this.fastaValidation.status} is not recognized`;
         }

         // Format the description as HTML.
         let descriptionHTML = description.length > 0
               ? `<div class="treesort--validation-description">${description}</div>`
               : "";

         if (this.fastaValidation.isValid) {

            let issueStatement = "";
            if (issues.length === 1) {
               issueStatement = " with one potential issue";
            } else if (issues.length > 1) {
               issueStatement = ` with ${issues.length} potential issues`
            }

            return `<div class="treesort--validation-summary">
               <div class="treesort--validation-title treesort--success">Your FASTA file is valid${issueStatement}</div>
               <div class="treesort--validation-title">Validation summary</div>
               ${descriptionHTML}
               ${summaryHTML}
               ${issuesHTML}
            </div>`;

         } else {

            return `<div class="treesort--validation-summary">
               <div class="treesort--validation-title treesort--error">Your FASTA file contains errors</div>
               <div class="treesort--validation-title">Validation summary</div>
               ${descriptionHTML}
               ${summaryHTML}
               ${issuesHTML}
            </div>`
         }
      },

      evaluateIsolateMap: function (identifierType_, isolateMap_) {

         const evaluation = new IdentifierEvaluation(identifierType_);

         if (!isolateMap_ || !(isolateMap_ instanceof Map) || isolateMap_.size < 1) {
            evaluation.status = FastaStatus.NO_VALID_ISOLATES;
            return evaluation;
         }

         // The total number of distinct segments found in the FASTA file.
         const segmentCount = this.fastaValidation.segments.size;

         // Assess the contents of the isolate map.
         for (const [identifier, idSegments] of isolateMap_.entries()) {

            if (!idSegments || idSegments.size < 1) { continue; }

            // If the identifier has whitespace in it, it's invalid.
            if (identifier.indexOf(" ") >= 0) {
               evaluation.idsWithSpaces += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.ID_WITH_SPACES)) {
                  evaluation.exampleIdentifiers.set(IdentifierStatus.ID_WITH_SPACES, identifier);
               }
            }

            if (this.REGEX_JS.INVALID_IDENTIFIER_CHARACTERS.test(identifier)) {
               evaluation.idsWithInvalidCharacters += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.ID_WITH_INVALID_CHARACTERS)) {
                  evaluation.exampleIdentifiers.set(IdentifierStatus.ID_WITH_INVALID_CHARACTERS, identifier);
               }
            }

            // Every identifier should have exactly one sequence per segment.
            // NOTE: This becomes complicated when all isolates don't have sequences for every segment
            // and might be invalid.
            let sequenceCount = [...idSegments.values()].reduce((total, value) => total + value, 0);

            if (sequenceCount == 0) {
               // NOTE: this is actually an error.
               continue;

            } else if (sequenceCount === 1) {
               evaluation.onlyOneSegment += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.ID_WITH_ONE_SEGMENT)) {
                  evaluation.exampleIdentifiers.set(IdentifierStatus.ID_WITH_ONE_SEGMENT, identifier);
               }

            } else if (sequenceCount < segmentCount) {
               // NOTE: This might be a bad idea if every isolate doesn't have a sequence for every segment found in the FASTA file!
               evaluation.notEnoughSegments += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.ID_WITH_NOT_ENOUGH_SEGMENTS)) {
                  evaluation.exampleIdentifiers.set(IdentifierStatus.ID_WITH_NOT_ENOUGH_SEGMENTS, identifier);
               }

            } else if (sequenceCount > segmentCount) {
               // NOTE: This might be a bad idea if isolates don't have a sequence for every segment found in the FASTA file!
               evaluation.duplicateSegments += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.ID_WITH_DUPLICATE_SEGMENTS)) {
                  evaluation.exampleIdentifiers.set(IdentifierStatus.ID_WITH_DUPLICATE_SEGMENTS, identifier);
               }

            } else if (sequenceCount === segmentCount) {
               evaluation.correctSegments += 1;
               if (!evaluation.exampleIdentifiers.has(IdentifierStatus.VALID_ID)) {

                  let example = identifier;

                  // Since we're only using the genome ID from a BV-BRC sequence ID as the identifier, include ".con.00001"
                  // at the end so it looks like a valid sequence ID.
                  if (identifierType_ === IdentifierType.SequenceID) {
                     example += ".con.00001";
                  }

                  evaluation.exampleIdentifiers.set(IdentifierStatus.VALID_ID, example);
               }
            }

            //---------------------------------------------------------------------------------------------------------------
            // Encode the isolate's segments as an 8 digit binary number so we can keep track
            // of what combinations of segments can be found in this isolate map.
            //---------------------------------------------------------------------------------------------------------------

            // Create a composite binary value that represents which segments the identifier has a sequence for.
            let segmentKey = 0b00000000;

            for (const segment of idSegments.keys()) {
               const segmentMask = SegmentMask[segment];
               segmentKey = segmentKey | segmentMask;
            }

            let keyCount = evaluation.segmentBins.get(segmentKey);
            if (!keyCount) { keyCount = 0; }
            evaluation.segmentBins.set(segmentKey, keyCount + 1);
         }

         // The ratio of correct/valid isolates to the expected isolate count.
         evaluation.correctVsExpected = evaluation.correctSegments / this.fastaValidation.counts.expectedIsolates;

         if (evaluation.correctSegments === 0) {

            // No valid isolates were found
            evaluation.status = FastaStatus.NO_VALID_ISOLATES;

         } else if (evaluation.correctSegments < this.settings.MIN_ISOLATE_COUNT) {

            // Not enough isolates for an analysis.
            evaluation.status = FastaStatus.NOT_ENOUGH_ISOLATES_FOR_ANALYSIS;

         } else if (evaluation.correctSegments < this.fastaValidation.minimumValidIsolates) {

            // Why do we have fewer than expected valid names?
            if (evaluation.onlyOneSegment > this.fastaValidation.maxInvalidIsolates) {

               // Identifier parsing error: Many of the isolates only had a sequence for a single segment, so
               // we probably included too much text in the calculated strain name.
               evaluation.status = FastaStatus.IDS_WITH_ONE_SEGMENT;

            } else if (evaluation.duplicateSegments > this.fastaValidation.maxInvalidIsolates) {

               // Identifier parsing error: Many of the isolates have duplicate segments.
               evaluation.status = FastaStatus.IDS_WITH_DUPLICATE_SEGMENTS;

            } else if (evaluation.notEnoughSegments > this.fastaValidation.maxInvalidIsolates) {

               // Identifier parsing error: we used too much of the header as the identifier.
               evaluation.status = FastaStatus.IDS_WITH_TOO_FEW_SEGMENTS;

            } else if (evaluation.idsWithInvalidCharacters > this.fastaValidation.maxInvalidIsolates) {

               // Identifier parsing error: Many of the isolates have invalid characters in their identifiers.
               evaluation.status = FastaStatus.IDS_WITH_INVALID_CHARACTERS;

            } else {

               // Probably some other parsing error.
               evaluation.status = FastaStatus.FEWER_ISOLATES_THAN_EXPECTED;
            }

         } else {

            // There are at least the minimum number of valid isolates (as compared to the expected number).
            evaluation.status = FastaStatus.FASTA_IS_VALID;
            evaluation.isValid = true;
         }

         return evaluation;
      },

      // Evaluate the isolate maps to determine which one is the best match for the FASTA file.
      findBestIsolateMap: function (isolateMaps_) {

         if (!isolateMaps_ || isolateMaps_.length < 1) {
            throw new Error("Invalid isolate maps");
         }

         let evaluation;
         let isolateMap;

         // If we find identifiers that start with "EPI_ISL_", it's unlikely that a different identifier was used.
         // We can immediately return the evaluation if any such isolates were found.
         isolateMap = isolateMaps_.get(IdentifierType.EPI_ISL);
         if (isolateMap && (isolateMap instanceof Map) && isolateMap.size > 0) {
            return this.evaluateIsolateMap(IdentifierType.EPI_ISL, isolateMap);
         }

         // If we find identifiers that start with a BV-BRC sequence ID, it's unlikely that a different
         // identifier was used. We can immediately return the evaluation if any such isolates were found.
         isolateMap = isolateMaps_.get(IdentifierType.SequenceID);
         if (isolateMap && (isolateMap instanceof Map) && isolateMap.size > 0) {
            return this.evaluateIsolateMap(IdentifierType.SequenceID, isolateMap);
         }

         // If we find identifiers that have the standard Influenza strain name format, it's unlikely that a different
         // identifier was used. We can immediately return the evaluation if any such isolates were found.
         isolateMap = isolateMaps_.get(IdentifierType.StrainName);
         if (isolateMap && (isolateMap instanceof Map) && isolateMap.size > 0) {
            return this.evaluateIsolateMap(IdentifierType.StrainName, isolateMap);
         }

         // TODO: Should we evaluate these last 2 types and compare before determining which one to return?

         // If the "pre-pipe" isolates have a successful evaluation, return it now.
         isolateMap = isolateMaps_.get(IdentifierType.PrePipe);
         if (isolateMap && (isolateMap instanceof Map) && isolateMap.size > 0) {
            evaluation = this.evaluateIsolateMap(IdentifierType.PrePipe, isolateMap);
            if (evaluation.isValid && evaluation.status === FastaStatus.FASTA_IS_VALID) {
               return evaluation;
            }
         }

         isolateMap = isolateMaps_.get(IdentifierType.FastaID);
         if (isolateMap && (isolateMap instanceof Map)) {
            evaluation = this.evaluateIsolateMap(IdentifierType.FastaID, isolateMap);
         }

         return evaluation;
      },

      // Format the array entries as a comma-delimited list with an Oxford comma (if there are at least 3 entries).
      formatArrayAsDelimitedList: function (array_) {

         if (!Array.isArray(array_) || array_.length < 1) { return ""; }

         let parsedArray = [];

         // Make sure there are no empty or null entries.
         array_.forEach(entry_ => {
            let entry = this.safeTrim(entry_);
            if (entry.length > 0) {
               parsedArray.push(entry);
            }
         })

         if (parsedArray.length === 0) {
            return "";
         } else if (parsedArray.length === 1) {
            return parsedArray[0];
         } else if (parsedArray.length === 2) {
            return `${parsedArray[0]} and ${parsedArray[1]}`;
         }

         let list = "";

         const lastIndex = parsedArray.length - 1;
         parsedArray.forEach((entry_, index_) => {
            if (list.length > 0) {
               list += (index_ === lastIndex) ? ", and " : ", ";
            }
            list += entry_;
         })

         return list;
      },

      // Highlight the isolate identifier in the header where it was found.
      formatExampleHeader(identifierType_) {

         if (!identifierType_) { return ""; }

         const example = this.fastaValidation.exampleHeaders.get(identifierType_);
         if (!example) { return ""; }

         // Highlight the identifier in the FASTA header.
         exampleHeader = example.header.replace(example.validIdentifier, `<span class="treesort--highlighted-text">${example.validIdentifier}</span>`);

         return `<div class="treesort--example-panel">
            <div class="treesort--example-message">Here's an example FASTA header with the identifier highlighted:</div>
            <pre class="treesort--example-header">${exampleHeader}</pre>
            <div class="treesort--example-help">If this isn't correct, please contact our technical support for assistance.</div>
         </div>`;
      },

      // Create a table displaying segment bins, each having a list of segments and the number of isolates with that combination of segments.
      formatSegmentBins: function (segmentBins_) {

         let rows = [];

         for (const [segmentMask, isolateCount] of segmentBins_.entries()) {

            let segments = [];

            StandardSegments.forEach(segment_ => {
               if (segmentMask & SegmentMask[segment_]) { segments.push(segment_); }
            })

            rows.push(`<tr>
               <td>${segments.join(", ")}</td>
               <td>${isolateCount.toLocaleString("en-US")}</td>
            </tr>`);
         }

         if (rows.length < 1) { return ""; }

         return `<table class="treesort--segment-bins">
            <tr class="treesort--header-row">
               <th class="treesort--segments-col">Segments</th>
               <th class="treesort--isolates-col">Isolates</th>
            </tr>
            ${rows.join("")}
         </table>`
      },

      formatSingularOrPlural: function (numericValue_, pluralWord_, singularWord_) {
         if (numericValue_ === 0) {
            return `No ${pluralWord_}`;
         } else if (numericValue_ === 1) {
            return `One ${singularWord_}`;
         } else {
            return `${numericValue_.toLocaleString("en-US")} ${pluralWord_}`;
         }
      },

      getExampleIdentifier: function (status_, preface_) {

         if (!this.fastaValidation.evaluation || !this.fastaValidation.evaluation.exampleIdentifiers) { return ""; }

         if (preface_ === null || typeof preface_ === "undefined") { preface_ = " Example: "; }

         let example = this.fastaValidation.evaluation.exampleIdentifiers.get(status_);
         if (!example) { return ""; }

         return `${preface_}<span class="treesort--fasta-header">${example}</span>`;
      },

      // Iterate over the virus taxon's segments to create list options.
      getSegmentOptions: function () {

         const segments = SegmentedViruses[this.virusTaxon].segments;
         if (!segments) { throw new Error("Invalid virus segment data"); }

         return segments.map((segment_) => {
            let label = segment_.name;
            if (segment_.isDefault) { label += " (default) "; }
            return {label: label, value: segment_.name};
         });
      },

      getValues: function () {

         let cladesPath = this.cladesPathEl.get("value");
         let deviation = this.deviationEl.get("value");
         let equalRates = this.equalRatesEl.get("checked");
         let inferenceMethod = this.inferenceMethodEl.get("value");
         let matchRegex = this.matchRegexEl.get("value");
         let matchType = this.matchTypeEl.get("value");
         let noCollapse = this.noCollapseEl.get("checked");
         let outputPath = this.outputPathEl.get("value");
         let outputFile = this.outputFileEl.get("value");
         let pValue = this.pValueEl.get("value");
         let refSegment = this.refSegmentEl.get("value");
         let refTreeInference = this.refTreeInferenceEl.get("value");
         let segments = "";

         // Segments
         if (this.segmentCheckboxes) {
            this.segmentCheckboxes.forEach(checkbox_ => {
               if (checkbox_.get("checked")) {
                  if (segments.length > 0) { segments += ","; }
                  segments += checkbox_.get("name");
               }
            })
         }

         let jobDescription;

         if (this.demo) {

            // Create an example job description.
            jobDescription = {
               "clades_path": "cladeInfo",
               "deviation": 2.0,
               "equal_rates": true,
               "inference_method": "local",
               "input_fasta_existing_dataset": null,
               "input_fasta_data": null,
               "input_fasta_file_id": "/testUser@bvbrc/home/TreeSort/swine_H1/swine_H1_HANA.fasta",
               "input_fasta_group_id": null,
               "input_source": "fasta_file_id",
               "match_regex": null,
               "match_type": "default",
               "no_collapse": true,
               "output_file": "annotatedTree",
               "output_path": "/testUser@bvbrc/home/TreeSort/swine_H1/output",
               "p_value": 0.001,
               "ref_segment": "HA",
               "ref_tree_inference": "FastTree",
               "segments": null
            }

         } else {

            // Create the job description JSON that will be submitted to the TreeSort service.
            jobDescription = {
               "clades_path": cladesPath,
               "deviation": deviation,
               "equal_rates": equalRates,
               "inference_method": inferenceMethod,
               "input_fasta_data": null, // TODO: Use fastaData in the future.
               "input_fasta_existing_dataset": null, // TODO: Use fastaExistingDataset in the future.
               "input_source": this.inputSource,
               "match_regex": matchRegex,
               "match_type": matchType,
               "no_collapse": noCollapse,
               "output_file": outputFile,
               "output_path": outputPath,
               "p_value": pValue,
               "ref_segment": refSegment,
               "ref_tree_inference": refTreeInference,
               "segments": segments
            };

            if (this.inputSource === InputSource.FastaFileID) {
               jobDescription["input_fasta_file_id"] =  this.fastaFileIdEl.get("value");
            } else {
               jobDescription["input_fasta_group_id"] = this.genomeGroup.get("value");
            }
         }

         if (this.validate()) { return jobDescription; }
      },

      // Handle a click event on the advanced options control.
      handleAdvancedOptionsClick() {
         this.advancedOptionsContainerEl.classList.toggle("visible");
      },

      // Child widgets still perform their own parsing; TreeSort controls when errors are displayed.
      handleDeviationChange: function () { return this.validate(); },
      handleOutputFileChange: function () { return this.validate(); },
      handleOutputPathChange: function () { return this.validate(); },
      handlePValueChange: function () { return this.validate(); },
      handleSegmentChange: function () {
         if (!this.validationContext.isSuspended && !this._fastaValidationPending) {
            this.validationContext.touched.add("refSegment");
         }
         return this.validate();
      },
      handleGenomeGroupChange: function () { return this.validate(); },

      handleFastaFileIdChange: async function () {

         const path = this.safeTrim(this.fastaFileIdEl.get("value"));
         const request = ++this._fastaValidationRequest;

         this._validatedFastaPath = "";
         this._fastaErrorMessage = "";
         this._fastaValidationPending = !!path;

         this.resetValidatedFASTA();

         this.restoreSegmentControls();

         this.matchTypeEl.set("value", MatchType.Default);
         this.matchRegexEl.set("value", "");
         this.fastaValidationPanelEl.innerHTML = path
            ? `<div class="treesort--validation-summary treesort--validating">
               <div class="treesort--validation-title">
                  <i class="fa icon-spinner fa-spin"></i> Validating FASTA file...
               </div>
            </div>` : "";

         this.validate();

         if (!path) { return false; }

         try {
            const fastaFile = await WorkspaceManager.getObject(path, false);

            // A different selection, Reset, or widget destruction makes this response obsolete.
            if (this._destroyed || request !== this._fastaValidationRequest || path !== this.safeTrim(this.fastaFileIdEl.get("value"))) {
               return false;
            }

            this._validatedFastaPath = path;

            if (!fastaFile || typeof fastaFile.data !== "string") {
               this._fastaErrorMessage = "Unable to retrieve this FASTA file";
            } else {
               this.validateFASTA(fastaFile.data);
               this.fastaValidationPanelEl.innerHTML = this.createSummary();

               if (!this.fastaValidation.isValid) {
                  this._fastaErrorMessage = ""; //"The FASTA file contains errors";
               }
               if (this.inputSource === InputSource.FastaFileID && this._rerunSegments && this.fastaValidation.isValid) {
                  this.segmentCheckboxes.forEach(checkbox_ => {
                     checkbox_.set("checked", !checkbox_.get("disabled")
                        && this._rerunSegments.includes(checkbox_.get("name")));
                  });
               }
               if (this.inputSource === InputSource.FastaFileID && this._rerunRefSegment && this.fastaValidation.segments.has(this._rerunRefSegment)) {
                  this.refSegmentEl.set("value", this._rerunRefSegment);
               }
            }
         } catch (error) {
            console.error(error);
            if (this._destroyed || request !== this._fastaValidationRequest) { return false; }
            this._validatedFastaPath = path;
            this.resetValidatedFASTA();
            this._fastaErrorMessage = "The FASTA file is invalid. Please resolve the reported issues or try another file.";
         } finally {
            if (!this._destroyed && request === this._fastaValidationRequest) {
               this._fastaValidationPending = false;
               this._rerunSegments = null;
               this._rerunRefSegment = null;
               if (this._fastaErrorMessage && this.fastaValidation.status === FastaStatus.NOT_YET_VALIDATED) {
                  this.fastaValidationPanelEl.innerHTML = "";
               }
               this.validate();
            }
         }
         return this.fastaValidation.isValid;
      },

      intakeRerunForm: function () {

         // We are assuming that there's only 1 rerun key in the query string parameters.
         let service_fields = window.location.search.replace('?', '');
         let rerun_fields = service_fields.split('=');
         if (rerun_fields.length < 1) { return; }

         let rerun_key = rerun_fields[1];

         try {
            // Look for an existing job_data object from session storage.
            let sessionStorage = window.sessionStorage;
            if (sessionStorage.hasOwnProperty(rerun_key)) {

               this.form_flag = true;

               // Deserialize the job_data
               let jobData = JSON.parse(sessionStorage.getItem(rerun_key));
               if (jobData) {

                  // Don't display the default values in the page controls.
                  this.displayDefaults = false;

                  // Populate page controls using job data.
                  this.populateFromJobData(jobData);
               }
            }
         } catch (error) {
            console.error(`Error during intakeRerunForm: ${error}`);
         } finally {
            sessionStorage.removeItem(rerun_key);
         }
      },

      // Is this deviation value valid?
      isDeviationValid: function (value_) {

         // Initialize the result
         let result = { isValid: true, errorMessage: null };

         value_ = this.safeTrim(value_);
         if (!value_) {

            // If no value was provided, get the value directly from the control.
            value_ = this.safeTrim(this.deviationEl.get("value"));
            if (!value_) {
               result.isValid = false;
               result.errorMessage = "Enter a number greater than or equal to 1";
               return result;
            }
         }

         const deviation = Number(value_);
         if (!Number.isFinite(deviation) || deviation < 1.0 || !this.deviationEl.isValid()) {
            result.isValid = false;
            result.errorMessage = "Enter a number greater than or equal to 1";
         }

         return result;
      },

      // A path is ready only after the current file's contents have passed validation.
      isFastaFileIdValid: function () {
         const selection = this.workspaceSelectionResult(this.fastaFileIdEl, "A FASTA file");
         if (!selection.isValid) { return selection; }
         const path = this.safeTrim(this.fastaFileIdEl.get("value"));
         if (this._fastaValidationPending || this._validatedFastaPath !== path) {
            return { isValid: false, pending: true, errorMessage: "Validating FASTA file..." };
         }
         return {
            isValid: !!this.fastaValidation.isValid,
            errorMessage: this._fastaErrorMessage // || "Select a valid FASTA file"
         };
      },

      // Is the output filename valid?
      isOutputFileValid: function (value_) {

         // Initialize the result
         let result = { isValid: true, errorMessage: null };

         value_ = this.safeTrim(value_);

         // If no value was provided, get the value directly from the control.
         if (!value_) { value_ = this.safeTrim(this.outputFileEl.get("value")); }

         if (!value_) {
            result.isValid = false;
            result.errorMessage = "Enter a valid output name";
         }

         return result;
      },

      // Is the output path valid?
      isOutputPathValid: function (value_) {

         // Initialize the result
         let result = { isValid: true, errorMessage: null };

         value_ = this.safeTrim(value_);

         // If no value was provided, get the value directly from the control.
         if (!value_) { value_ = this.safeTrim(this.outputPathEl.get("value")); }

         if (!value_) {
            result.isValid = false;
            result.errorMessage = "Select an output folder";
         }

         return result;
      },

      // Is the p-value valid?
      isPValueValid: function (value_) {

         // Initialize the result
         let result = { isValid: true, errorMessage: null };

         value_ = this.safeTrim(value_);

         // If no value was provided, get the value directly from the control.
         if (!value_) { value_ = this.safeTrim(this.pValueEl.get("value")); }

         const pValue = Number(value_);
         if (!value_ || !Number.isFinite(pValue) || pValue < 0 || pValue > 1.0 || !this.pValueEl.isValid()) {
            result.isValid = false;
            result.errorMessage = "Enter a number between 0 and 1.0";
         }

         return result;
      },

      // Is the reference segment valid?
      isRefSegmentValid: function () {

         // Initialize the result
         let result = { isValid: true, errorMessage: null };

         // Segment validation is only relevant for FASTA input
         if (this.inputSource !== InputSource.FastaFileID) { return result; }

         if (!this.segmentCheckboxes) { throw new Error("Invalid segment checkboxes"); }

         // Get the reference segment for comparison.
         const refSegment = this.refSegmentEl.get("value");

         // Was this segment found in the FASTA input file?
         if (!refSegment) {
            return { isValid: false, errorMessage: "Select a reference segment" };
         }
         if (this.fastaValidation.isValid && !this.fastaValidation.segments.has(refSegment)) {
            result.isValid = false;
            result.errorMessage = `Segment ${refSegment} was not found in the FASTA input file`;
            return result;
         }

         // Make sure the segment selected as the reference segment is checked.
         this.segmentCheckboxes.forEach(checkbox_ => {
            if (!checkbox_.get("checked")) {
               const segment = checkbox_.get("name");
               if (segment == refSegment) {
                  result.isValid = false;
                  result.errorMessage = `${refSegment} should be checked in order to be the reference segment`;
               }
            }
         })

         return result;
      },

      // Normalize an accepted segment name as a standard segment name.
      normalizeSegment: function (segment_) {

         segment_ = segment_.toUpperCase();

         switch (segment_) {
            case "M1":
            case "M2":
            case "MP":
               return "M";
            case "NS1":
            case "NS2":
            case "NEP":
               return "NS";
            default:
               return segment_;
         }
      },

      onReset: function () {

         this.suspendValidation();
         // Invalidate in-flight downloads before Dijit resets any child widgets.
         ++this._fastaValidationRequest;
         this._fastaValidationPending = false;
         this._validatedFastaPath = "";
         this._fastaErrorMessage = "";
         this.resetValidatedFASTA();
         this.inherited(arguments);
         this.defer(() => { this.setDefaultValues(); }, 0);

         return true;
      },

      openJobsList: function () {
         Topic.publish('/navigate', { href: '/job/' });
      },

      // Populate page controls using job data.
      populateFromJobData: function (jobData) {

         if (!jobData) { throw new Error("Invalid job data"); }

         // Suspend/skip validation on controls that are required but default to an empty value.
         this.suspendValidation();

         if (jobData.clades_path) { this.cladesPathEl.set("value", jobData.clades_path); }
         if (jobData.deviation) { this.deviationEl.set("value", jobData.deviation); }
         if (jobData.equal_rates !== undefined) { this.equalRatesEl.set("checked", !!jobData.equal_rates); }
         if (jobData.inference_method) { this.inferenceMethodEl.set("value", jobData.inference_method); }
         if (jobData.match_regex) { this.matchRegexEl.set("value", jobData.match_regex); }
         if (jobData.match_type) { this.matchTypeEl.set("value", jobData.match_type); }
         if (jobData.no_collapse !== undefined) { this.noCollapseEl.set("checked", !!jobData.no_collapse); }
         if (jobData.output_file) { this.outputFileEl.set("value", jobData.output_file); }
         if (jobData.output_path) { this.outputPathEl.set("value", jobData.output_path); }
         if (jobData.p_value !== undefined) { this.pValueEl.set("value", jobData.p_value); }
         if (jobData.ref_segment) { this.refSegmentEl.set("value", jobData.ref_segment); }
         if (jobData.ref_tree_inference) { this.refTreeInferenceEl.set("value", jobData.ref_tree_inference); }
         this._rerunSegments = jobData.input_source === InputSource.FastaFileID && jobData.segments ? jobData.segments.split(",") : null;
         this._rerunRefSegment = jobData.input_source === InputSource.FastaFileID ? jobData.ref_segment : null;

         // Restore input source and trigger show/hide logic
         if (jobData.input_source) {
            this.inputSource = jobData.input_source;

            if (jobData.input_source === InputSource.FastaFileID) {
               this.input_fasta.set("checked", true);
               if (jobData.input_fasta_file_id) {
                  this.fastaFileIdEl.set("value", jobData.input_fasta_file_id);
               }
            } else {
               this.input_genome_group.set("checked", true);
               if (jobData.input_fasta_group_id) {
                  this.genomeGroup.set("value", jobData.input_fasta_group_id);
               }
            }

            // Apply show/hide without triggering re-validation mid-population
            this.onInputChange(null);
         }

         if (jobData.input_source === InputSource.FastaFileID && jobData.segments) {
            const segmentArray = jobData.segments.split(",");

            // Iterate over all segment checkboxes.
            this.segmentCheckboxes.forEach(checkbox_ => {

               // If the segment array contains the checkbox name, checked = true.
               checkbox_.set("checked", segmentArray.includes(checkbox_.get("name")));
            });
         }

         // Wait until the form controls have been modified to de-suspend the validation context.
         this.resumeValidation();
         return;
      },

      // Re-initialize the FASTA validation data.
      resetValidatedFASTA: function () {
         this.fastaValidation = new FastaValidation();
      },

      resubmit: function () {
         domClass.remove(query('.service_form')[0], 'hidden');
         domClass.remove(query('.appSubmissionArea')[0], 'hidden');
         query('.reSubmitBtn').style('visibility', 'hidden');
      },

      // Safely trim non-null values and return an empty string for a null value.
      safeTrim: function (value_) {
         if (value_ === null || value_ === undefined) { return ""; }
         if (typeof value_ === 'string' || value_ instanceof String) { return value_.trim(); }
         return String(value_);
      },

      // Update the form controls with default values.
      setDefaultValues() {

         // Suspend/skip validation on controls that are required but default to an empty value.
         this.suspendValidation();
         ++this._fastaValidationRequest;
         this._fastaValidationPending = false;
         this._validatedFastaPath = "";
         this._fastaErrorMessage = "";
         this._rerunSegments = null;
         this._rerunRefSegment = null;
         this.resetValidatedFASTA();

         // Populate all controls with default values.
         this.cladesPathEl.set("value", "");
         this.deviationEl.set("value", 2);
         this.equalRatesEl.set("checked", false);
         this.fastaFileIdEl.set("value", "");
         this.fastaFileIdEl.searchBox.set("value", "");
         this.genomeGroup.set("value", "");
         this.genomeGroup.searchBox.set("value", "");
         this.inferenceMethodEl.set("value", InferenceMethod.Local);
         this.matchRegexEl.set("value", "");
         this.matchTypeEl.set("value", MatchType.Default);
         this.noCollapseEl.set("checked", true);
         this.outputFileEl.set("value", "");
         this.outputPathEl.set("value", this.defaultPath);
         this.pValueEl.set("value", 0.001);
         this.refSegmentEl.set("value", this.defaultRefSegment);
         this.refTreeInferenceEl.set("value", RefTreeInference.FastTree);

         // Reset input source back to FASTA
         this.inputSource = InputSource.FastaFileID;
         this.input_fasta.set("checked", true);

         // Re-apply show/hide state consistent with FASTA mode
         this.fasta_table.style.display = "table";
         this.fastaValidationPanelEl.style.display = "block";
         this.fastaValidationPanelEl.innerHTML = "";
         this.genome_group_table.style.display = "none";
         this.segmentsContainerEl.style.display = "flex";
         this.segmentsMessageEl.style.display = "block";

         // Reset required fields
         this.fastaFileIdEl.set("required", true);
         this.genomeGroup.set("required", false);

         this.restoreSegmentControls();

         // Wait until the form controls have been modified to de-suspend the validation context.
         this.resumeValidation();

         return;
      },

      startup: function() {

         if (this._started) { return; }
         if (this.requireAuth && (window.App.authorizationToken === null || window.App.authorizationToken === undefined)) {
            return;
         }

         this.form_flag = false;
         this.suspendValidation();

         this.inherited(arguments);
         // Run after AppBase's state watcher so content checks and uploads also govern Submit.
         this.own(this.watch("state", () => { this.validate(); }));

         if (window.App.user) {

            // Get the default path and assign it to the output path element.
            this.defaultPath = WorkspaceManager.getDefaultFolder() || this.activeWorkspacePath;
            this.outputPathEl.set('value', this.defaultPath);
         }

         // Populate the select lists.
         this.inferenceMethodEl.set("options", InferenceMethodOptions);
         this.refSegmentEl.set("options", this.getSegmentOptions());
         this.refTreeInferenceEl.set("options", RefTreeInferenceOptions);

         // Dynamically generate segment controls and add them to the page.
         this.createSegmentControls();

         // Add a click event handler to the container of the segment controls.
         this.segmentsContainerEl.addEventListener("click", (event_) => {

            // Labels and Dijit checkboxes already toggle the input themselves.
            if (event_.target.closest("input, label, .dijitCheckBox")) { return true; }

            // Get the parent DIV and its "data-index" attribute.
            const segmentControl = event_.target.closest("div.treesort--segment-control");

            // Get the data index attribute to determine the associated checkbox.
            if (!segmentControl) { return false; }
            const strIndex = segmentControl.getAttribute("data-index");
            if (!strIndex) { return false; }

            const index = parseInt(strIndex);
            if (isNaN(index)) { return false; }

            // Find the checkbox at this index and toggle its value.
            const checkbox = this.segmentCheckboxes[index];
            if (!checkbox || checkbox.get("disabled")) { return false; }

            checkbox.set('checked', !checkbox.get('checked'));
            this.handleSegmentChange();
         })

         // Reruns inherit defaults for optional parameters that older jobs did not record.
         this.setDefaultValues();
         try {
            // NOTE: this sets this.displayDefaults to false if we are populating the page controls using job data.
            this.intakeRerunForm();

         } catch (error) {
            console.error(error);
         }

         this._started = true;
         this.resumeValidation();
      },

      // Reset interaction history without making required fields optional.
      suspendValidation: function () {
         this.validationContext.isSuspended = true;
         this.validationContext.submitted = false;
         this.validationContext.touched.clear();
         this.getValidationFields().forEach(field_ => {
            field_.widget._hasBeenBlurred = false;
            if (field_.widget.searchBox) { field_.widget.searchBox._hasBeenBlurred = false; }
         });
         this.validate();
      },

      // During FASTA validation, update the isolate map with this identifier and its segment count.
      // An isolate map has identifiers as keys and segment maps as values. An identifier's segment map
      // has segment names as keys and the number of sequences for that segment as the value.
      updateIsolateMap: function (identifier_, isolateMap_, segment_) {

         let segmentCount = NaN;
         let segments = null;

         // Has this identifier already been added to the map? If so, get its collection of segments.
         if (isolateMap_.has(identifier_)) {
            segments = isolateMap_.get(identifier_);
         }

         if (!segments || segments.size < 1) {

            // The identifier hasn't been added to the isolate map yet, so create a new collection of segments.
            segments = new Map();
            segmentCount = 1;

         } else if (segments.has(segment_)) {

            // If the segment is already in the segment lookup, get and increment its count.
            segmentCount = segments.get(segment_) + 1;

         } else {

            // The identifier has segments but this segment hasn't been added yet.
            segmentCount = 1;
         }

         // Replace the segment's count.
         segments.set(segment_, segmentCount);

         // Replace the identifier's segments.
         isolateMap_.set(identifier_, segments);

         return isolateMap_;
      },

      // Update the list of selectable ref segments.
      updateSegmentOptions: function () {

         // TODO: We should probably display an error if there aren't any segments...
         if (!this.fastaValidation.segments || !(this.fastaValidation.segments instanceof Map) || this.fastaValidation.segments.size < 1) { return; }

         // Get all possible segments for the virus taxon.
         const allSegments = SegmentedViruses[this.virusTaxon].segments;
         if (!allSegments) { throw new Error("Invalid virus segment data"); }

         let options = [];

         // Iterate over all possible segments and add an option if it's in the validatedFASTA data. Note: the reason
         // we're comparing against all segments is the "isDefault" attribute. This could be simplified if we maintain
         // the default segment separately.
         allSegments.forEach((segment_) => {

            if (!this.fastaValidation.segments.has(segment_.name)) { return; }

            let option = {
               label: segment_.name,
               value: segment_.name
            }

            if (segment_.isDefault) {
               option.label += " (default)";
               option.selected = true;
            }

            options.push(option);
         })

         this.refSegmentEl.set("options", options);
      },

      // Validity checks have no presentation side effects, including for workspace selectors.
      workspaceSelectionResult: function (widget_, label_) {
         if (widget_.get("disabled")) { return { isValid: true }; }
         const value = this.safeTrim(widget_.get("value"));
         const displayed = this.safeTrim(widget_.searchBox.get("displayedValue"));
         const empty = !value && !displayed;
         const validPath = value.charAt(0) === "/" && value.split("/").length >= 3
            && !value.includes("undefined");
         return {
            isValid: (!widget_.get("required") && empty)
               || (validPath && widget_.searchBox.isValid()),
            errorMessage: "Select " + label_,
            empty: empty
         };
      },

      getValidationFields: function () {
         const fastaMode = this.inputSource === InputSource.FastaFileID;
         return [
            {
               name: "fasta",
               widget: this.fastaFileIdEl,
               message: this.fastaFileIdMessageEl,
               active: fastaMode,
               result: this.isFastaFileIdValid()
            },
            {
               name: "genomeGroup",
               widget: this.genomeGroup,
               active: !fastaMode,
               result: this.workspaceSelectionResult(this.genomeGroup, "a genome group")
            },
            {
               name: "outputPath",
               widget: this.outputPathEl,
               message: this.outputPathMessageEl,
               result: this.workspaceSelectionResult(this.outputPathEl, "an output folder")
            },
            {
               name: "outputFile",
               widget: this.outputFileEl,
               message: this.outputFileMessageEl,
               result: this.isOutputFileValid()
            },
            {
               name: "deviation",
               widget: this.deviationEl,
               message: this.deviationMessageEl,
               result: this.isDeviationValid()
            },
            {
               name: "pValue",
               widget: this.pValueEl,
               message: this.pValueMessageEl,
               result: this.isPValueValid()
            },
            {
               name: "refSegment",
               widget: this.refSegmentEl,
               message: this.segmentsMessageEl,
               active: fastaMode,
               result: this.isRefSegmentValid()
            },
            {
               name: "inferenceMethod",
               widget: this.inferenceMethodEl,
               result: { isValid: this.inferenceMethodEl.isValid(), errorMessage: "Select an inference method" }
            },
            {
               name: "refTreeInference",
               widget: this.refTreeInferenceEl,
               result: { isValid: this.refTreeInferenceEl.isValid(), errorMessage: "Select a reference tree inference method" }
            }
         ];
      },

      displayFieldValidation: function (field_) {
         const widget = field_.widget;
         const result = field_.result;
         const active = field_.active !== false && !widget.get("disabled");
         const showError = active && !result.isValid && !result.pending
            && !this.validationContext.isSuspended
            && (this.validationContext.submitted || this.validationContext.touched.has(field_.name)
               || (field_.name === "fasta" && !!this._fastaErrorMessage));
         const state = !active || result.isValid ? "" : (showError ? "Error" : "Incomplete");
         const message = showError ? result.errorMessage : "";
         widget.set("state", state);
         widget.set("message", message);
         if (field_.message) { field_.message.textContent = message; }

         const input = widget.searchBox || widget;

         if (widget.searchBox) {
            input.set("state", state);
            input.set("message", message);

            // The shared selector also adds these classes directly; keep the local presentation consistent.
            domClass.toggle(input.domNode, "dijitError", showError);
            domClass.toggle(input.domNode, "dijitTextBoxError", showError);
         }
         if (input.focusNode) { input.focusNode.setAttribute("aria-invalid", showError ? "true" : "false"); }
         if (widget.focusNode) { widget.focusNode.setAttribute("aria-invalid", showError ? "true" : "false"); }
      },

      // Called by AppBase startup/upload handlers and by form changes. Never marks unrelated fields as visited.
      validate: function (showErrors_) {
         if (!this.validationContext || this._validating) { return false; }
         if (showErrors_ === true) { this.validationContext.submitted = true; }
         this._validating = true;
         let valid = false;
         try {
            const fields = this.getValidationFields();
            valid = !this.demo && !this.validationContext.isSuspended
               && this.activeUploads.length === 0 && fields.every(field_ => field_.active === false || field_.widget.get("disabled") || field_.result.isValid);
            fields.forEach(field_ => this.displayFieldValidation(field_));
         } finally {
            this._validating = false;
            // AppBase watches form state as well; this is the final authority on submission readiness.
            this.submitButton.set("disabled", !valid);
         }
         return valid;
      },

      onSubmit: function (event_) {
         if (!this.validate(true)) {
            if (event_) { event_.preventDefault(); event_.stopPropagation(); }
            return false;
         }
         return this.inherited(arguments);
      },

      // Validate the format of the deflines/headers in the FASTA input file.
      validateFASTA: function (fasta_) {

         /*
         FastTree requirements for the FASTA input file (from https://morgannprice.github.io/fasttree/)
         - The characters ":,()" are not allowed in sequence names. If any of these characters are present, FastTree will fail to parse the resulting tree.
         - By default, any text after the first space on a description line will be treated as a comment and will be ignored.
           For example, the line ">Ecoli arcA protein" is treated as introducing a sequence named "Ecoli". Use the -quote option to change this behavior,
           or replace spaces with underscores.
         - Each description line must be under 5,000 characters long, but sequence lines can be any length.
         */

         // Re-initialize the FASTA validation results that will be populated by this function.
         this.fastaValidation = new FastaValidation();

         if (!fasta_) {
            // Update the validation results and exit.
            this.fastaValidation.isValid = false;
            this.fastaValidation.status = FastaStatus.EMPTY_FASTA;
            return false;
         }

         // Isolate maps for each identifier type.
         // - An isolate map has identifiers as keys and segment maps as values.
         // - An identifier's segment map has segment names as keys and the number of sequences for that segment as the value.
         const epiIslIsolates = new Map();
         const fastaIdIsolates = new Map();
         const prePipeIsolates = new Map();
         const sequenceIdIsolates = new Map();
         const strainNameIsolates = new Map();

         //------------------------------------------------------------------------------------------------------------
         // The actual FASTA validation starts here
         //------------------------------------------------------------------------------------------------------------

         // Iterate over all header lines.
         for (const header of (fasta_.match(/^>([^\n]*)\r?\n/gm) || [])) {

            if (!header || header.length < 1) {
               this.fastaValidation.counts.invalidSequences += 1;
               continue;
            }

            this.fastaValidation.counts.totalSequences += 1;

            //------------------------------------------------------------------------------------------------------------
            // Look for identifier types
            //------------------------------------------------------------------------------------------------------------

            // The default id in a FASTA header
            const fastaIdMatch = header.match(this.REGEX_JS.FASTA_ID);
            const fastaID = (!fastaIdMatch || fastaIdMatch.length < 2 || !fastaIdMatch[1])
               ? null
               : this.safeTrim(fastaIdMatch[1]);

            // A GISAID ID that starts with EPI_ISL.
            const epiIslMatch = header.match(this.REGEX_JS.EPI_ISL_ID);
            const epiIslID = (!epiIslMatch || epiIslMatch.length < 2 || !epiIslMatch[1])
               ? null
               : this.safeTrim(epiIslMatch[1]);

            // Everything to the left of the first pipe symbol.
            const prePipeMatch = header.match(this.REGEX_JS.PRE_PIPE_ID);
            const prePipeID = (!prePipeMatch || prePipeMatch.length < 2 || !prePipeMatch[1])
               ? null
               : this.safeTrim(prePipeMatch[1]);

            // A BV-BRC sequence ID
            const sequenceIdMatch = header.match(this.REGEX_JS.BV_BRC_SEQUENCE_ID);
            const sequenceID = (!sequenceIdMatch || sequenceIdMatch.length < 2 || !sequenceIdMatch[1])
               ? null
               : this.safeTrim(sequenceIdMatch[1]);

            // A standard Influenza strain name
            const strainNameMatch = header.match(this.REGEX_JS.STRAIN_NAME_ID);
            const strainNameID = (!strainNameMatch || strainNameMatch.length < 2 || !strainNameMatch[1])
               ? null
               : this.safeTrim(strainNameMatch[1]);


            // Uncomment this to display all possible identifiers parsed from the header.
            //console.log(`fastaID = ${fastaID || "-"}, epi = ${epiIslID || "-"}, prePipe = ${prePipeID || "-"}, sequence ID = ${sequenceID || "-"}, strain = ${strainNameID || "-"}`)

            // Look for a segment name.
            let segMatch = header.match(this.REGEX_JS.SEGMENT);
            let segment = (!segMatch || segMatch.length < 2 || !segMatch[1])
               ? null
               : (this.safeTrim(segMatch[1])).toUpperCase();

            if (!segment || !AcceptedSegments.includes(segment)) {
               this.fastaValidation.counts.invalidSegments += 1;
               segment = null; // For easier comparison later on.
            }

            // Keep track of non-standard segment aliases.
            if (SegmentAliases.includes(segment)) {
               this.fastaValidation.segmentAliases.add(segment);
            }

            // Look for a date.
            let dateMatch = header.match(this.REGEX_JS.DATE);
            let date = (!dateMatch || dateMatch.length < 2 || !dateMatch[1])
               ? null
               : this.safeTrim(dateMatch[1]);

            // TODO: we could also make sure the date string is a valid date.
            if (!date) {
               this.fastaValidation.counts.invalidDates += 1;
               date = null;
            }

            if (!segment || !date || (!fastaID && !epiIslID && !prePipeID && !sequenceID && !strainNameID)) {
               this.fastaValidation.counts.invalidSequences += 1;
               continue;
            }

            // Normalize the segment name.
            segment = this.normalizeSegment(segment);

            // This header is valid.
            this.fastaValidation.counts.validSequences += 1;

            // Update the segment name map.
            let segmentCount = this.fastaValidation.segments.get(segment) || 0;
            this.fastaValidation.segments.set(segment, segmentCount + 1);

            // Update the isolate maps with the identifier and segment count.
            if (fastaID) {
               this.updateIsolateMap(fastaID, fastaIdIsolates, segment);
               this.fastaValidation.addExampleHeader(header, IdentifierType.FastaID, fastaID);
            }
            if (epiIslID) {
               this.updateIsolateMap(epiIslID, epiIslIsolates, segment);
               this.fastaValidation.addExampleHeader(header, IdentifierType.EPI_ISL, epiIslID);
            }
            if (prePipeID) {
               this.updateIsolateMap(prePipeID, prePipeIsolates, segment);
               this.fastaValidation.addExampleHeader(header, IdentifierType.PrePipe, prePipeID);
            }
            if (sequenceID) {
               this.updateIsolateMap(sequenceID, sequenceIdIsolates, segment);
               this.fastaValidation.addExampleHeader(header, IdentifierType.SequenceID, sequenceID);
            }
            if (strainNameID) {
               this.updateIsolateMap(strainNameID, strainNameIsolates, segment);
               this.fastaValidation.addExampleHeader(header, IdentifierType.StrainName, strainNameID);
            }
         }

         // At this point, we have processed all of the FASTA headers and have 1) a count of valid, invalid, and total headers,
         // 2) segment counts for each identifier, and 3) a list of all segments with sequences.

         if (this.fastaValidation.counts.validSequences === 0) {
            this.fastaValidation.status = FastaStatus.NO_VALID_SEQUENCES;
            return false;
         }

         // We can now calculate the total number of expected isolates based on the number of unique segment names and the total number of sequences.
         const expectedIsolates = Math.floor(this.fastaValidation.counts.totalSequences / this.fastaValidation.segments.size);
         this.fastaValidation.counts.expectedIsolates = expectedIsolates;

         // There needs to be at least this number of isolates to be considered valid.
         this.fastaValidation.minimumValidIsolates = Math.floor(this.settings.FASTA_ERROR_THRESHOLD * expectedIsolates);

         // Any more than this number of isolates is considered significant (not a minor error).
         this.fastaValidation.maxInvalidIsolates = Math.floor((1.0 - this.settings.FASTA_ERROR_THRESHOLD) * expectedIsolates);


         // Create a map of isolate maps as the parameter for the findBestIsolateMap function.
         const isolateMaps = new Map([
            [IdentifierType.EPI_ISL, epiIslIsolates],
            [IdentifierType.FastaID, fastaIdIsolates],
            [IdentifierType.PrePipe, prePipeIsolates],
            [IdentifierType.SequenceID, sequenceIdIsolates],
            [IdentifierType.StrainName, strainNameIsolates]
         ]);

         // Evaluate the isolate maps to determine which one is the best match for the FASTA file.
         const bestEvaluation = this.findBestIsolateMap(isolateMaps);

         // Update the FASTA validation object using the best evaluation.
         if (bestEvaluation != null) {
            this.fastaValidation.evaluation = bestEvaluation;
            this.fastaValidation.identifierType = bestEvaluation.identifierType;
            this.fastaValidation.isValid = bestEvaluation.isValid;

            // Use the identifier type to select a match type and Python regex. Note that
            // some match types have an implicit regex that is provided by TreeSort.
            switch (bestEvaluation.identifierType) {
               case IdentifierType.EPI_ISL:
                  this.fastaValidation.matchType = MatchType.EPI;
                  this.fastaValidation.regex = "";
                  break;
               case IdentifierType.FastaID:
                  this.fastaValidation.matchType = MatchType.Default;
                  this.fastaValidation.regex = "";
                  break;
               case IdentifierType.PrePipe:
                  this.fastaValidation.matchType = MatchType.Regex;
                  this.fastaValidation.regex = this.REGEX_PYTHON.prePipeID;
                  break;
               case IdentifierType.SequenceID:
                  this.fastaValidation.matchType = MatchType.Regex;
                  this.fastaValidation.regex = this.REGEX_PYTHON.BV_BRC_SEQUENCE_ID;
                  break;
               case IdentifierType.StrainName:
                  this.fastaValidation.matchType = MatchType.Strain;
                  this.fastaValidation.regex = "";
                  break;
            }

            this.fastaValidation.status = bestEvaluation.status;

            // TODO: Do we need to update the correct/invalid counts based on the evaluation?
            console.log("FASTA validation results:", this.fastaValidation);

         } else {
            // TODO: populate this.fastaValidation using defaults or a failed evaluation.
            return false;
         }

         if (!this.fastaValidation.isValid) {
            return false;
         }

         //------------------------------------------------------------------------------------------------------------
         // This is the end of actual FASTA validation. Next we will assess the results and formulate error messages.
         //------------------------------------------------------------------------------------------------------------

         if (this.inputSource === InputSource.FastaFileID) {

            // Disable checkboxes for segments not found in the FASTA file.
            this.segmentCheckboxes.forEach(checkbox_ => {
               const segment = checkbox_.get("name");
               if (!this.fastaValidation.segments.has(segment)) {
                  checkbox_.set("checked", false);
                  checkbox_.set("disabled", true);
               } else {
                  checkbox_.set("checked", true);
                  checkbox_.set("disabled", false);
               }
            })

            // Update the list of selectable ref segments.
            this.updateSegmentOptions();

            // Validate the ref segment.
            this.handleSegmentChange();
         }

         // Set the match type.
         this.matchTypeEl.set("value", this.fastaValidation.matchType);

         // Set the matchRegexEl
         this.matchRegexEl.set("value", this.fastaValidation.regex);

         return true;
      },

      onInputChange: function () {
         const fastaMode = this.input_fasta.get("checked");
         const source = fastaMode ? InputSource.FastaFileID : InputSource.GenomeGroup;
         const changed = this.inputSource !== source;
         this.inputSource = source;
         this.fastaFileIdEl.set("required", fastaMode);
         this.genomeGroup.set("required", !fastaMode);
         this.fasta_table.style.display = fastaMode ? "table" : "none";
         this.fastaValidationPanelEl.style.display = fastaMode ? "block" : "none";
         this.genome_group_table.style.display = fastaMode ? "none" : "table";
         if (changed) { this.restoreSegmentControls(); }
         this.validate();
      }

   });
});
