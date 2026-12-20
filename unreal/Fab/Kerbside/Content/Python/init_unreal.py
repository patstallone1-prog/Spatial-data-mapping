"""Kerbside: runs when the editor starts with the plugin on (Unreal runs every init_unreal.py it
finds in an enabled plugin's Content/Python). Adds the Kerbside menu and, once the editor is up,
offers to install the Marina, or carries on an install the editor was restarted for."""
import kerbside_install

kerbside_install.register()
