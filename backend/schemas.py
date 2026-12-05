from typing import Literal
from pydantic import BaseModel

ReviewType = Literal["WIDE_BALL", "NO_BALL"]
CallLabel = Literal["WIDE_BALL", "NO_BALL", "FAIR_DELIVERY"]
SuggestionLabel = Literal["WIDE_BALL", "NO_BALL"]
DecisionMode = Literal["USE_SUGGESTION", "OVERRIDE_SUGGESTION"]


class UmpireDecisionInput(BaseModel):
    ai_suggestion: SuggestionLabel
    decision_mode: DecisionMode
    final_call: CallLabel
    notes: str = ""
