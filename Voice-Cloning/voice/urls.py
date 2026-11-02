
from django.urls import path

from .views import (
    list_tones,
    voice_clone
)


urlpatterns = [

    path(
        "clone/",
        voice_clone,
        name="voice-clone"
    ),

    path(
        "tones/",
        list_tones,
        name="voice-tones"
    ),

]
