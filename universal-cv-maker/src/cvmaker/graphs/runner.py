"""Run graphs with persistence."""

def run_graph(graph, run_id: str, graph_input: dict, on_node=None):
    """Run graph and stream updates."""
    config = {"configurable": {"thread_id": run_id}}
    result = None
    
    for update in graph.stream(graph_input, config, stream_mode="updates"):
        node_name = next(iter(update))
        if on_node:
            on_node(node_name)
        result = graph.get_state(config).values
    
    return result or {}
