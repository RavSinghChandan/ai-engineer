"""Test file naming."""
from cvmaker.core.naming import file_stem, to_ascii

def test_to_ascii():
    """Convert accents to ASCII."""
    assert to_ascii("Zoë Müller") == "Zoe Muller"
    # C++ becomes C++ (special chars removed by file_stem, not to_ascii)
    assert to_ascii("C++") == "C++"

def test_file_stem():
    """Generate filename stem."""
    stem = file_stem("C Kumar", "SAP", "AI Engineer", 4)
    assert stem == "C_Kumar_SAP_AI_Engineer_4Yrs"
