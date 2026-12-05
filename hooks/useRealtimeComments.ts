// hooks/useRealtimeComments.ts
'use client'

import { useEffect, useRef } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { rowToComment, type Comment } from '@/lib/comments'
import { createClient } from '@/lib/auth'
import { createResync, uniqueChannelName } from '@/lib/realtime-resync'

interface UseRealtimeCommentsOptions {
  videoVersionId: string
  onInsert: (comment: Comment) => void
  onUpdate: (comment: Comment) => void
  onDelete: (commentId: string) => void
  /** Re-read the list: on every SUBSCRIBED (first join and rejoins) and when the tab turns visible. */
  onResync?: () => void
}

export function useRealtimeComments({
  videoVersionId,
  onInsert,
  onUpdate,
  onDelete,
  onResync,
}: UseRealtimeCommentsOptions): void {
  const onResyncRef = useRef(onResync)
  onResyncRef.current = onResync

  useEffect(() => {
    if (!videoVersionId) return

    const supabase = createClient()
    const channelName = uniqueChannelName(`video-version:${videoVersionId}`)
    const resync = createResync({ onResync: () => onResyncRef.current?.(), resyncOnFirst: true })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleChange = (payload: RealtimePostgresChangesPayload<Record<string, any>>) => {
      if (payload.eventType === 'INSERT') {
        onInsert(rowToComment(payload.new))
      } else if (payload.eventType === 'UPDATE') {
        onUpdate(rowToComment(payload.new))
      } else if (payload.eventType === 'DELETE') {
        const id = (payload.old as { id?: string }).id
        if (id) onDelete(id)
      }
    }

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'comments',
          filter: `video_version_id=eq.${videoVersionId}`,
        },
        handleChange
      )
      .subscribe(resync.onStatus)

    return () => {
      resync.dispose()
      void supabase.removeChannel(channel)
    }
  }, [videoVersionId, onInsert, onUpdate, onDelete])
}
