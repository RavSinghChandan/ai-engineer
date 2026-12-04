"""Tailor CV to job description."""
from langgraph.graph import StateGraph, START, END
from typing import TypedDict, Literal

class TailorState(TypedDict):
    """State for tailor graph."""
    job_analysis: dict
    tailored_content: dict
    round: int
    errors: list[str]
    passed: bool
    result_id: str

class TailorNodes:
    """Graph nodes for tailoring."""
    
    def __init__(self, deps):
        self.deps = deps
    
    async def load(self, state: TailorState) -> dict:
        return state
    
    async def analyze_job(self, state: TailorState) -> dict:
        return state
    
    async def match(self, state: TailorState) -> dict:
        return state
    
    async def write(self, state: TailorState) -> dict:
        return state
    
    async def guard(self, state: TailorState) -> dict:
        return state
    
    async def render(self, state: TailorState) -> dict:
        return state
    
    async def score(self, state: TailorState) -> dict:
        return state
    
    def route(self, state: TailorState) -> Literal["write", "finalize"]:
        if state.get("passed") or state.get("round", 0) >= self.deps.max_rounds:
            return "finalize"
        return "write"
    
    async def finalize(self, state: TailorState) -> dict:
        return state

def build_tailor_graph(deps, checkpointer=None):
    """Build the tailor CV graph."""
    nodes = TailorNodes(deps)
    g = StateGraph(TailorState)
    
    for name in ("load", "analyze_job", "match", "write", "guard", "render", "score", "finalize"):
        g.add_node(name, getattr(nodes, name))
    
    g.add_edge(START, "load")
    g.add_edge("load", "analyze_job")
    g.add_edge("analyze_job", "match")
    g.add_edge("match", "write")
    g.add_edge("write", "guard")
    g.add_edge("guard", "render")
    g.add_edge("render", "score")
    g.add_conditional_edges("score", nodes.route, {"write": "write", "finalize": "finalize"})
    g.add_edge("finalize", END)
    
    return g.compile(checkpointer=checkpointer)
