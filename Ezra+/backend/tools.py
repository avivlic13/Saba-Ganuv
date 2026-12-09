"""Function declarations exposed to the Gemini Live model (PRD §5.3 step JSON).

The model guides ONE remote press at a time (closed loop): it reports the next single press,
the app watches for the TV screen to change, and the model re-checks before the next press.
"""
from google.genai import types

PRESSES = ["up", "down", "left", "right", "ok", "back", "home", "none"]

REPORT_STEP = types.FunctionDeclaration(
    name="report_step",
    description=(
        "Call this BEFORE every instruction you speak. It reports where things are on screen "
        "and the ONE next button press. The result tells you exactly what to say."
    ),
    parameters=types.Schema(
        type=types.Type.OBJECT,
        properties={
            "detected_platform": types.Schema(
                type=types.Type.STRING,
                description="Best guess of TV OS and app, e.g. 'GoogleTV_Home' or 'GoogleTV_YouTube'.",
            ),
            "goal": types.Schema(
                type=types.Type.STRING, description="The user's overall goal, e.g. 'Turn on YouTube subtitles'."
            ),
            "subtask": types.Schema(
                type=types.Type.STRING,
                description=(
                    "The current small task: reaching ONE item on the current screen, e.g. "
                    "'Highlight the settings gear' or 'Open the Subtitles menu'."
                ),
            ),
            "subtask_number": types.Schema(type=types.Type.INTEGER),
            "total_subtasks": types.Schema(type=types.Type.INTEGER, description="Estimated number of subtasks."),
            "previous_press_result": types.Schema(
                type=types.Type.STRING,
                enum=["first_step", "moved_as_expected", "did_not_move", "moved_wrong_way", "new_screen"],
                description="What happened after the previous press, judged from the CURRENT image.",
            ),
            "target_type": types.Schema(
                type=types.Type.STRING,
                enum=["tv_ui_element", "remote_button", "none"],
            ),
            "target_label": types.Schema(type=types.Type.STRING, description="Item the subtask is trying to reach."),
            "focus_label": types.Schema(
                type=types.Type.STRING,
                description="Item highlighted on the TV RIGHT NOW in the current image.",
            ),
            "focus_bbox_norm": types.Schema(
                type=types.Type.ARRAY,
                items=types.Schema(type=types.Type.INTEGER),
                description=(
                    "Bounding box of the highlighted item in the current camera frame, "
                    "[ymin, xmin, ymax, xmax] each 0-1000. Empty array if unclear."
                ),
            ),
            "target_bbox_norm": types.Schema(
                type=types.Type.ARRAY,
                items=types.Schema(type=types.Type.INTEGER),
                description=(
                    "Bounding box of the target in the current camera frame, "
                    "[ymin, xmin, ymax, xmax] each 0-1000. Empty array if not visible."
                ),
            ),
            "target_direction": types.Schema(
                type=types.Type.STRING,
                description=(
                    "Where the target is relative to the highlight, e.g. 'below and to the left', "
                    "'directly right', or 'same item' if the highlight is already on it."
                ),
            ),
            "next_press": types.Schema(
                type=types.Type.STRING,
                enum=PRESSES,
                description=(
                    "The ONE next button to press. One arrow moves the highlight one item. "
                    "'ok' only when the highlight is ON the target. 'none' when the goal is done "
                    "or you need the user to do something else first (e.g. point the camera)."
                ),
            ),
        },
        property_ordering=[
            "detected_platform", "goal", "subtask", "subtask_number", "total_subtasks",
            "previous_press_result", "target_type", "target_label", "focus_label",
            "focus_bbox_norm", "target_bbox_norm", "target_direction", "next_press",
        ],
        required=[
            "goal", "subtask", "previous_press_result", "target_type", "target_label",
            "focus_label", "focus_bbox_norm", "target_bbox_norm", "target_direction", "next_press",
        ],
    ),
)

TOOLS = [types.Tool(function_declarations=[REPORT_STEP])]
